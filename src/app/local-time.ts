import { localMinute } from "../domain/access";
export { localMinute };

/** Строгий разбор с обратной проверкой: Date не должен исправлять дату или пропуск часов. */
export const parseLocalMinute = (value: unknown): Date | null => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const [year, month, day, hour, minute] = value.split(/[-T:]/).map(Number);
  if (
    year < 1 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  )
    return null;
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(hour, minute, 0, 0);
  return localMinute(date) === value ? date : null;
};

export const validateBounds = (bounds: { startsAt?: unknown; expiresAt?: unknown }): string[] => {
  const errors: string[] = [];
  for (const field of ["startsAt", "expiresAt"] as const) {
    if (bounds[field] !== undefined && !parseLocalMinute(bounds[field])) {
      errors.push(`поле ${field}: требуется существующее локальное время YYYY-MM-DDTHH:mm`);
    }
  }
  if (
    errors.length === 0 &&
    typeof bounds.startsAt === "string" &&
    typeof bounds.expiresAt === "string" &&
    bounds.expiresAt < bounds.startsAt
  ) {
    errors.push("expiresAt не может быть раньше startsAt");
  }
  return errors;
};

/** Отзыв имеет собственную исключённую границу и не ограничен исходным интервалом. */
export const validateRevocation = (permission: {
  startsAt?: unknown;
  expiresAt?: unknown;
  revokedAt?: unknown;
}): string[] => {
  if (permission.revokedAt === undefined) return [];
  if (!parseLocalMinute(permission.revokedAt))
    return ["поле revokedAt: требуется существующее локальное время YYYY-MM-DDTHH:mm"];
  if (permission.startsAt === undefined && permission.expiresAt === undefined)
    return ["поле revokedAt допустимо только у временного разрешения"];
  return [];
};
