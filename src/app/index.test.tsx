import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { exportConfig } from "./config-file";
import { useSimulator } from "./index";
import { STORAGE_KEY } from "./storage";

const bounds = { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T10:00" };
const subject = { type: "user" as const, id: "anna" };

describe("операции приложения со сроками", () => {
  it("выдаёт временное рядом с постоянным, ошибку и дубликат не сохраняет", () => {
    const { result } = renderHook(() => useSimulator());
    act(() => {
      expect(result.current.grantPermission(subject, "ledger", bounds)).toBe("granted");
    });
    expect(result.current.config.permissions.at(-1)).toMatchObject(bounds);
    const before = result.current.config;
    const saved = localStorage.getItem(STORAGE_KEY);
    act(() => {
      expect(result.current.grantPermission(subject, "ledger", bounds)).toBe("exists");
    });
    act(() => {
      expect(
        result.current.grantPermission(subject, "ledger", {
          startsAt: bounds.expiresAt,
          expiresAt: bounds.startsAt,
        }),
      ).toEqual({ error: expect.stringMatching(/expiresAt/) });
    });
    expect(result.current.config).toBe(before);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  });
});

it("редактирует только сроки выбранного ID, очищает границы и исключает себя из дубликатов", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "ledger", bounds);
  });
  const id = result.current.config.permissions.at(-1)!.id;
  const neighbors = result.current.config.permissions.slice(0, -1);
  act(() => {
    expect(result.current.updatePermission(id, bounds)).toBe("updated");
  });
  act(() => {
    expect(result.current.updatePermission(id, { ...bounds, expiresAt: "2026-03-01T11:00" })).toBe(
      "updated",
    );
  });
  expect(result.current.config.permissions.at(-1)).toEqual({
    id,
    subject,
    serviceId: "ledger",
    startsAt: bounds.startsAt,
    expiresAt: "2026-03-01T11:00",
  });
  act(() => {
    result.current.updatePermission(id, { expiresAt: "2026-03-01T11:00" });
  });
  expect(result.current.config.permissions.at(-1)).not.toHaveProperty("startsAt");
  const saved = localStorage.getItem(STORAGE_KEY);
  act(() => {
    expect(result.current.updatePermission(id, {})).toBe("exists");
  });
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  act(() => {
    expect(result.current.updatePermission(id, { expiresAt: "invalid" })).toEqual({
      error: expect.any(String),
    });
  });
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  act(() => {
    result.current.removePermission("p1");
  });
  act(() => {
    expect(result.current.updatePermission(id, {})).toBe("updated");
  });
  expect(result.current.config.permissions.at(-1)).toEqual({ id, subject, serviceId: "ledger" });
  expect(result.current.config.permissions.slice(0, -1)).toEqual(neighbors.slice(1));
});

it("обновляет текущее состояние по минуте, фокусу и видимости и снимает таймер", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T08:59:42"));
  const { result, unmount } = renderHook(() => useSimulator());
  try {
    act(() => {
      result.current.grantPermission(subject, "ledger", bounds);
    });
    const id = result.current.config.permissions.at(-1)!.id;
    expect(result.current.permissionState(id)).toBe("not-started");
    act(() => {
      vi.advanceTimersByTime(18000);
    });
    expect(result.current.permissionState(id)).toBe("active");
    vi.setSystemTime(new Date("2026-03-01T10:01"));
    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(result.current.permissionState(id)).toBe("expired");
    vi.setSystemTime(new Date("2026-03-01T08:59"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.permissionState(id)).toBe("not-started");
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

it("инициализирует локальный выбранный момент и сохраняет его при смене дня и фокуса", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T09:15:42"));
  const { result, unmount } = renderHook(() => useSimulator());
  try {
    const expected = "2026-03-01T09:15";
    expect(result.current.evaluationTime).toBe(expected);
    act(() => {
      result.current.setEvaluationTime("2026-03-01T09:30");
    });
    vi.setSystemTime(new Date("2026-03-02T09:15:42Z"));
    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      vi.advanceTimersByTime(60000);
    });
    expect(result.current.evaluationTime).toBe("2026-03-01T09:30");
    expect(result.current.evaluationError).toBeNull();
    expect(result.current.config).not.toHaveProperty("evaluationTime");
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

it.each(["0001-01-01T09:00", "0099-12-31T23:59", "2026-03-01T09:30"])(
  "преобразует %s в локальный Date без сдвига года и времени",
  (value) => {
    const { result } = renderHook(() => useSimulator());
    act(() => {
      result.current.grantPermission(subject, "mail", { startsAt: value, expiresAt: value });
      result.current.setEvaluationTime(value);
    });
    expect(result.current.evaluationError).toBeNull();
    expect(result.current.checkAccess("anna", "mail")?.granted).toBe(true);
    expect(result.current.evaluationTime).toBe(value);
  },
);

it.each(["", "2026-02-30T09:00", "2026-03-01T09:00Z"])(
  "скрывает расчёт при неверном моменте %s",
  (value) => {
    const { result } = renderHook(() => useSimulator());
    act(() => {
      result.current.setEvaluationTime(value);
    });
    expect(result.current.evaluationError).toEqual(expect.any(String));
    expect(result.current.checkAccess("anna", "ledger")).toBeNull();
  },
);

it("отклоняет пропущенное время и принимает повторяющееся локальное время", () => {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone !== "America/Los_Angeles") return;
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.setEvaluationTime("2026-03-08T02:30");
  });
  expect(result.current.evaluationTime).toBe("2026-03-08T02:30");
  expect(result.current.evaluationError).toEqual(expect.any(String));
  expect(result.current.checkAccess("anna", "ledger")).toBeNull();
  act(() => {
    result.current.grantPermission(subject, "mail", {
      startsAt: "2026-11-01T01:30",
      expiresAt: "2026-11-01T01:30",
    });
    result.current.setEvaluationTime("2026-11-01T01:30");
  });
  expect(result.current.checkAccess("anna", "mail")?.granted).toBe(true);
});

it("отклоняет неверные операции отзыва без изменения конфигурации и хранилища", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "mail", bounds);
  });
  const id = result.current.config.permissions.at(-1)!.id;
  const unchanged = (operation: () => unknown, message: RegExp) => {
    const before = result.current.config;
    const saved = localStorage.getItem(STORAGE_KEY);
    act(() => {
      expect(operation()).toEqual({ error: expect.stringMatching(message) });
    });
    expect(result.current.config).toBe(before);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  };
  unchanged(() => result.current.revokePermission("missing", "2026-03-01T09:30"), /не найдено/);
  unchanged(() => result.current.revokePermission("p1", "2026-03-01T09:30"), /Постоянное/);
  for (const value of ["2026-02-30T09:00", "2026-03-01T09:30:01", "2026-03-01T09:30Z"]) {
    unchanged(() => result.current.revokePermission(id, value), /revokedAt/);
  }
  act(() => {
    result.current.setEvaluationTime("");
  });
  unchanged(() => result.current.revokePermission(id), /revokedAt/);
  act(() => {
    expect(result.current.revokePermission(id, "2026-03-01T09:30")).toBe("revoked");
  });
  unchanged(() => result.current.revokePermission(id, "2026-03-01T09:45"), /уже отозвано/);
  expect(result.current.config.permissions.at(-1)?.revokedAt).toBe("2026-03-01T09:30");
});

it("редактирование срока сохраняет отзыв, очистка обеих границ отклоняется", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "mail", bounds);
  });
  const id = result.current.config.permissions.at(-1)!.id;
  act(() => {
    result.current.revokePermission(id, "2026-03-01T09:30");
  });
  act(() => {
    expect(result.current.updatePermission(id, { expiresAt: "2026-03-02T10:00" })).toBe("updated");
  });
  expect(result.current.config.permissions.at(-1)).toEqual({
    id,
    subject,
    serviceId: "mail",
    expiresAt: "2026-03-02T10:00",
    revokedAt: "2026-03-01T09:30",
  });
  const before = result.current.config;
  const saved = localStorage.getItem(STORAGE_KEY);
  act(() => {
    expect(result.current.updatePermission(id, {})).toEqual({
      error: expect.stringMatching(/отозванное.*постоянным/),
    });
  });
  expect(result.current.config).toBe(before);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
});

it("сохраняет показанную конфигурацию только после подтверждения", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => result.current.removePermission("p1"));
  localStorage.setItem("other", "значение другого приложения");
  const before = result.current.config;
  const beforeExport = result.current.exportJson();
  const saved = Object.entries(localStorage);
  const incoming = {
    ...before,
    permissions: before.permissions.filter(({ id }) => id !== "p3"),
  };
  const file = exportConfig(incoming);

  act(() => result.current.prepareImport(file));
  expect(result.current.importPreview?.rows).toEqual([{ kind: "removed", id: "p3" }]);
  expect(result.current.config).toBe(before);
  expect(result.current.exportJson()).toBe(beforeExport);
  expect(Object.entries(localStorage)).toEqual(saved);

  act(() => result.current.cancelImport());
  expect(result.current.importPreview).toBeNull();
  expect(result.current.config).toBe(before);
  expect(result.current.exportJson()).toBe(beforeExport);
  expect(Object.entries(localStorage)).toEqual(saved);

  act(() => result.current.prepareImport(file));
  act(() => {
    expect(result.current.confirmImport()).toEqual({ ok: true });
  });
  expect(result.current.importPreview).toBeNull();
  expect(result.current.config).toEqual(incoming);
  expect(result.current.exportJson()).toBe(file);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(file);
  expect(localStorage.getItem("other")).toBe("значение другого приложения");
});

it("учитывает отзыв, сделанный пока файл импорта читался", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "repository", bounds);
    result.current.setEvaluationTime("2026-03-01T09:30");
  });
  const id = result.current.config.permissions.at(-1)!.id;
  const file = result.current.exportJson();
  const finishReading = result.current.prepareImport;
  act(() => {
    expect(result.current.revokePermission(id)).toBe("revoked");
  });
  expect(result.current.checkAccess("anna", "repository")?.granted).toBe(false);
  act(() => finishReading(file));
  expect(result.current.importPreview?.rows).toContainEqual({
    kind: "kept",
    id,
    revokedAt: "2026-03-01T09:30",
    fields: [],
  });
  act(() => {
    expect(result.current.confirmImport()).toEqual({ ok: true, preservedRevocations: true });
  });
  expect(result.current.checkAccess("anna", "repository")?.granted).toBe(false);
});

it.each([
  ["2026-03-01T09:15", "2026-03-01T09:15"],
  ["2026-03-01T09:45", "2026-03-01T09:30"],
])("при импорте отзыва на %s сохраняет более ранний момент %s", (revokedAt, expected) => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "repository", bounds);
  });
  const original = result.current.config.permissions.at(-1)!;
  const incoming = {
    ...original,
    expiresAt: "2026-03-01T11:00",
    revokedAt,
  };
  act(() => {
    result.current.revokePermission(original.id, "2026-03-01T09:30");
  });
  const current = result.current.config;
  const file = exportConfig({
    ...current,
    permissions: [
      ...current.permissions.slice(0, -1),
      incoming,
      { ...original, id: "independent" },
    ],
  });
  act(() => result.current.prepareImport(file));
  act(() => {
    expect(result.current.confirmImport()?.ok).toBe(true);
    result.current.setEvaluationTime(expected);
  });
  const access = result.current.checkAccess("anna", "repository");
  expect(access?.sources).toEqual([{ kind: "direct", permissionId: "independent" }]);
  expect(access?.explanation).toContainEqual({
    kind: "direct",
    permissionId: original.id,
    status: "revoked",
    startsAt: bounds.startsAt,
    expiresAt: "2026-03-01T11:00",
    revokedAt: expected,
  });
});

it("отклоняет весь импорт, если он превращает отозванную запись в постоянную", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "repository", bounds);
  });
  const { id } = result.current.config.permissions.at(-1)!;
  act(() => {
    result.current.revokePermission(id, "2026-03-01T09:30");
  });
  const before = result.current.exportJson();
  const saved = localStorage.getItem(STORAGE_KEY);
  const file = exportConfig({
    ...result.current.config,
    permissions: [{ id, subject, serviceId: "repository" }],
  });
  act(() => result.current.prepareImport(file));
  expect(result.current.importPreview).toBeNull();
  expect(result.current.importErrors).toEqual([
    expect.stringMatching(/permissions\[0\].*revokedAt/),
  ]);
  expect(result.current.exportJson()).toBe(before);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
});

it("пересчитывает показанные изменения после правки и отзыва и отклоняет старое подтверждение", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "repository", bounds);
  });
  const { id } = result.current.config.permissions.at(-1)!;
  act(() => result.current.prepareImport(result.current.exportJson()));
  expect(result.current.importPreview?.empty).toBe(true);

  act(() => {
    result.current.updatePermission(id, { ...bounds, expiresAt: "2026-03-01T11:00" });
  });
  const field = { field: "expiresAt", before: "2026-03-01T11:00", after: bounds.expiresAt };
  expect(result.current.importPreview?.rows).toEqual([{ kind: "changed", id, fields: [field] }]);

  const confirmBeforeRevocation = result.current.confirmImport;
  act(() => {
    result.current.revokePermission(id, "2026-03-01T09:30");
    const savedAfterRevocation = localStorage.getItem(STORAGE_KEY);
    expect(confirmBeforeRevocation()).toBeNull();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(savedAfterRevocation);
  });
  expect(result.current.importPreview?.rows).toEqual([
    { kind: "kept", id, revokedAt: "2026-03-01T09:30", fields: [field] },
  ]);
  act(() => {
    expect(result.current.confirmImport()).toEqual({ ok: true, preservedRevocations: true });
  });
  expect(result.current.config.permissions.at(-1)).toMatchObject({
    id,
    ...bounds,
    revokedAt: "2026-03-01T09:30",
  });
  expect(localStorage.getItem(STORAGE_KEY)).toBe(result.current.exportJson());
});

it("закрывает предпросмотр постоянной записи, если во время предпросмотра её временный аналог отозван", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "repository", bounds);
  });
  const { id } = result.current.config.permissions.at(-1)!;
  const file = exportConfig({
    ...result.current.config,
    permissions: [{ id, subject, serviceId: "repository" }],
  });
  act(() => result.current.prepareImport(file));
  expect(result.current.importPreview).not.toBeNull();
  act(() => {
    result.current.revokePermission(id, "2026-03-01T09:30");
  });
  expect(result.current.importPreview).toBeNull();
  expect(result.current.importErrors).toEqual([expect.stringContaining(`«${id}»`)]);
  expect(result.current.config.permissions.at(-1)?.revokedAt).toBe("2026-03-01T09:30");
  expect(localStorage.getItem(STORAGE_KEY)).toBe(result.current.exportJson());
  act(() => result.current.removePermission(id));
  expect(result.current.importPreview).toBeNull();
});

it("возвращает объяснение на выбранный момент без изменения конфигурации", () => {
  const { result } = renderHook(() => useSimulator());
  act(() => {
    result.current.grantPermission(subject, "mail", bounds);
  });
  const id = result.current.config.permissions.at(-1)!.id;
  const before = result.current.config;
  const saved = localStorage.getItem(STORAGE_KEY);
  for (const [time, status] of [
    ["08:59", "pending"],
    ["09:00", "active"],
    ["10:01", "expired"],
  ]) {
    act(() => {
      result.current.setEvaluationTime("2026-03-01T" + time);
    });
    expect(result.current.checkAccess("anna", "mail")?.explanation).toContainEqual({
      kind: "direct",
      permissionId: id,
      status,
      ...bounds,
    });
    expect(result.current.config).toBe(before);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  }
  act(() => {
    result.current.setEvaluationTime("");
  });
  expect(result.current.checkAccess("anna", "mail")).toBeNull();
});
