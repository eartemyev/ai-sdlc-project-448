import { validateRevocation, validateBounds } from "./local-time";
import type { Config, Subject, Permission } from "../domain/model";

const sameSubject = (left: Subject, right: Subject): boolean =>
  left.type === right.type && left.id === right.id;

const nextPermissionId = (config: Config): string => {
  const taken = new Set(config.permissions.map(({ id }) => id));
  let number = config.permissions.length + 1;
  while (taken.has(`p${number}`)) {
    number += 1;
  }
  return `p${number}`;
};

/** Выдаёт разрешение. Если такое уже есть, конфигурация не меняется. */
export const addPermission = (
  config: Config,
  subject: Subject,
  serviceId: string,
  bounds: Pick<Permission, "startsAt" | "expiresAt"> = {},
): Config => {
  const errors = validateBounds(bounds);
  if (errors.length) throw new Error(errors.join("; "));
  const exists = config.permissions.some(
    (permission) =>
      sameSubject(permission.subject, subject) &&
      permission.serviceId === serviceId &&
      permission.startsAt === bounds.startsAt &&
      permission.expiresAt === bounds.expiresAt,
  );
  if (exists) {
    return config;
  }
  return {
    ...config,
    permissions: [
      ...config.permissions,
      { id: nextPermissionId(config), subject: { ...subject }, serviceId, ...bounds },
    ],
  };
};

/** Снимает ровно одно разрешение по идентификатору. Остальные источники доступа не трогает. */
export const removePermission = (config: Config, permissionId: string): Config => ({
  ...config,
  permissions: config.permissions.filter(({ id }) => id !== permissionId),
});

/** Меняет только границы выбранной записи, не объединяя независимые разрешения. */
export const editPermission = (
  config: Config,
  permissionId: string,
  bounds: Pick<Permission, "startsAt" | "expiresAt">,
): Config => {
  const errors = validateBounds(bounds);
  if (errors.length) throw new Error(errors.join("; "));
  const selected = config.permissions.find(({ id }) => id === permissionId);
  if (!selected) throw new Error("Разрешение не найдено");
  if (selected.revokedAt !== undefined && !bounds.startsAt && !bounds.expiresAt)
    throw new Error("Нельзя сделать отозванное разрешение постоянным");
  const duplicate = config.permissions.some(
    (permission) =>
      permission.id !== permissionId &&
      sameSubject(permission.subject, selected.subject) &&
      permission.serviceId === selected.serviceId &&
      permission.startsAt === bounds.startsAt &&
      permission.expiresAt === bounds.expiresAt,
  );
  if (duplicate) return config;
  return {
    ...config,
    permissions: config.permissions.map((permission) =>
      permission.id === permissionId
        ? {
            id: permission.id,
            subject: permission.subject,
            serviceId: permission.serviceId,
            ...(permission.revokedAt !== undefined ? { revokedAt: permission.revokedAt } : {}),
            ...bounds,
          }
        : permission,
    ),
  };
};

/** Сохраняет исходный срок и прекращает действие только выбранного источника. */
export const revokePermission = (
  config: Config,
  permissionId: string,
  revokedAt: string,
): Config => {
  const selected = config.permissions.find(({ id }) => id === permissionId);
  if (!selected) throw new Error("Разрешение не найдено");
  if (!selected.startsAt && !selected.expiresAt)
    throw new Error("Постоянное разрешение нельзя отозвать досрочно");
  if (selected.revokedAt !== undefined) throw new Error("Разрешение уже отозвано");
  const errors = validateRevocation({ ...selected, revokedAt });
  if (errors.length) throw new Error(errors.join("; "));
  return {
    ...config,
    permissions: config.permissions.map((permission) =>
      permission.id === permissionId ? { ...permission, revokedAt } : permission,
    ),
  };
};

/** Для той же записи импорт может приблизить отзыв, но не отменить или отложить его. */
export const preserveRevocations = (current: Config, imported: Config) => {
  const currentById = new Map(current.permissions.map((permission) => [permission.id, permission]));
  const errors: string[] = [];
  const preservedIds = new Set<string>();
  const permissions = imported.permissions.map((permission, index) => {
    const previous = currentById.get(permission.id);
    if (
      !previous?.revokedAt ||
      previous.serviceId !== permission.serviceId ||
      !sameSubject(previous.subject, permission.subject) ||
      (permission.revokedAt !== undefined && permission.revokedAt <= previous.revokedAt)
    ) {
      return permission;
    }
    if (!permission.startsAt && !permission.expiresAt) {
      errors.push(
        `permissions[${index}]: отозванное разрешение «${permission.id}» нельзя сделать постоянным (revokedAt)`,
      );
      return permission;
    }
    preservedIds.add(permission.id);
    return { ...permission, revokedAt: previous.revokedAt };
  });
  return errors.length > 0
    ? { ok: false as const, errors }
    : { ok: true as const, config: { ...imported, permissions }, preservedIds };
};
