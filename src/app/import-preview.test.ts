import { expect, it } from "vitest";
import { exportConfig, parseConfigFile } from "./config-file";
import { buildImportPreview } from "./import-preview";
import { seedConfig } from "./seed";
import type { Config } from "../domain/model";

const preview = (current: Config, text: string) => {
  const parsed = parseConfigFile(text);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return buildImportPreview(current, parsed.config);
};

it("сравнивает итоговые разрешения по ID и показывает изменённые поля", () => {
  const [p1, p2, p3, p4, p5] = seedConfig.permissions;
  const current = { ...seedConfig, permissions: [p1, p2, p3, p4, { ...p5, id: "p6" }] };
  const incoming = {
    ...seedConfig,
    permissions: [
      p1,
      p2,
      { ...p3, subject: { type: "group" as const, id: "support" }, serviceId: "mail" },
      p4,
      p5,
    ],
  };
  expect(preview(current, exportConfig(incoming))).toMatchObject({
    ok: true,
    config: incoming,
    rows: [
      {
        id: "p3",
        kind: "changed",
        fields: [
          { field: "subjectType", before: "user", after: "group" },
          { field: "subjectId", before: "boris", after: "support" },
          { field: "serviceId", before: "repository", after: "mail" },
        ],
      },
      { id: "p5", kind: "added" },
      { id: "p6", kind: "removed" },
    ],
  });
});

it("считает файл с другим порядком полей той же конфигурацией", () => {
  const [p1, ...rest] = seedConfig.permissions;
  const { id, serviceId, subject } = p1;
  const incoming = {
    ...seedConfig,
    permissions: [{ serviceId, subject: { id: subject.id, type: subject.type }, id }, ...rest],
  };
  expect(preview(seedConfig, exportConfig(incoming))).toMatchObject({
    ok: true,
    empty: true,
    rows: [],
  });
});

it.each([
  {
    ...seedConfig,
    users: seedConfig.users.map((user) => ({ ...user, name: "Другое имя" })),
  },
  { ...seedConfig, permissions: [...seedConfig.permissions].reverse() },
])("отличает изменения справочников и порядка от совпадения", (incoming) => {
  expect(preview(seedConfig, exportConfig(incoming))).toMatchObject({
    ok: true,
    empty: false,
    rows: [],
    config: incoming,
  });
});

it.each([
  ["2026-03-01T09:45", "kept", "2026-03-01T09:30"],
  ["2026-03-01T09:15", "changed", "2026-03-01T09:15"],
])("показывает срок и классифицирует отзыв из файла на %s как %s", (revokedAt, kind, expected) => {
  const p3 = {
    ...seedConfig.permissions[2],
    expiresAt: "2026-03-01T10:00",
    revokedAt: "2026-03-01T09:30",
  };
  const current = { ...seedConfig, permissions: [p3] };
  const next = { ...p3, expiresAt: "2026-03-01T11:00", revokedAt };
  const result = preview(current, exportConfig({ ...current, permissions: [next] }));
  expect(result).toMatchObject({
    ok: true,
    config: { permissions: [{ expiresAt: "2026-03-01T11:00", revokedAt: expected }] },
    rows: [
      {
        id: "p3",
        kind,
        ...(kind === "kept" ? { revokedAt: expected } : {}),
        fields: [
          { field: "expiresAt", before: "2026-03-01T10:00", after: "2026-03-01T11:00" },
          ...(kind === "changed"
            ? [{ field: "revokedAt", before: "2026-03-01T09:30", after: expected }]
            : []),
        ],
      },
    ],
  });
});
