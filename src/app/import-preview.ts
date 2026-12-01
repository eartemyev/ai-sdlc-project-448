import type { Config, Permission } from "../domain/model";
import type { ImportPreview, ImportPreviewFieldChange } from "./index";
import { preserveRevocations } from "./permissions";

type PermissionField = ImportPreviewFieldChange["field"];

const permissionFields = (permission: Permission): Record<PermissionField, string | undefined> => ({
  subjectType: permission.subject.type,
  subjectId: permission.subject.id,
  serviceId: permission.serviceId,
  startsAt: permission.startsAt,
  expiresAt: permission.expiresAt,
  revokedAt: permission.revokedAt,
});

const orderedLists = (config: Config) => [
  config.users.map(({ id, name, groupIds }) => [id, name, groupIds]),
  config.groups.map(({ id, name }) => [id, name]),
  config.services.map(({ id, name }) => [id, name]),
  config.permissions.map(({ id }) => id),
];

const changedFields = (previous: Permission, next: Permission): ImportPreviewFieldChange[] => {
  const before = permissionFields(previous);
  const after = permissionFields(next);
  const fields = Object.keys(before) as PermissionField[];
  return fields
    .filter((field) => before[field] !== after[field])
    .map((field) => ({ field, before: before[field], after: after[field] }));
};

export const buildImportPreview = (current: Config, imported: Config) => {
  const merged = preserveRevocations(current, imported);
  if (!merged.ok) return merged;

  const { config, preservedIds } = merged;
  const currentById = new Map(current.permissions.map((permission) => [permission.id, permission]));
  const importedIds = new Set(config.permissions.map(({ id }) => id));
  const rows: ImportPreview["rows"] = [];

  for (const permission of config.permissions) {
    const { id, revokedAt } = permission;
    const previous = currentById.get(id);
    if (!previous) {
      rows.push({ kind: "added", id });
      continue;
    }
    const fields = changedFields(previous, permission);
    if (revokedAt !== undefined && preservedIds.has(id)) {
      rows.push({ kind: "kept", id, revokedAt, fields });
    } else if (fields.length > 0) {
      rows.push({ kind: "changed", id, fields });
    }
  }
  for (const { id } of current.permissions) {
    if (!importedIds.has(id)) rows.push({ kind: "removed", id });
  }

  const empty =
    rows.length === 0 &&
    JSON.stringify(orderedLists(current)) === JSON.stringify(orderedLists(config));
  return { ...merged, rows, empty };
};
