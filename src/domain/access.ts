import type { Config, Permission } from "./model";

export const localMinute = (date: Date): string => {
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export type PermissionState = "active" | "not-started" | "expired" | "revoked";

export const evaluatePermission = (
  permission: Pick<Permission, "startsAt" | "expiresAt" | "revokedAt">,
  at: Date,
): PermissionState => {
  const minute = localMinute(at);
  if (permission.revokedAt && minute >= permission.revokedAt) return "revoked";
  if (permission.startsAt && minute < permission.startsAt) return "not-started";
  if (permission.expiresAt && minute > permission.expiresAt) return "expired";
  return "active";
};

export type AccessQuery = {
  userId: string;
  serviceId: string;
  /** Момент расчёта. Модуль не читает часы, время приходит от вызывающего. */
  at: Date;
};

export type AccessSource =
  | { kind: "direct"; permissionId: string }
  | { kind: "group"; permissionId: string; groupId: string };

export type InactiveAccessSource = AccessSource & {
  startsAt?: string;
  expiresAt?: string;
  revokedAt?: string;
  reason: "not-started" | "expired" | "revoked";
};
export type AccessResult = {
  granted: boolean;
  sources: AccessSource[];
  inactiveSources?: InactiveAccessSource[];
};

export type AccessExplanationItem = AccessSource & {
  status: "active" | "pending" | "expired" | "revoked";
  startsAt?: string;
  expiresAt?: string;
  revokedAt?: string;
};

export type ExplainedAccessResult = AccessResult & {
  explanation: AccessExplanationItem[];
};

export const explainAccess = (config: Config, query: AccessQuery): ExplainedAccessResult => {
  const groupIds = config.users.find(({ id }) => id === query.userId)?.groupIds ?? [];
  const forService = config.permissions.filter(({ serviceId }) => serviceId === query.serviceId);
  const direct = forService.filter(
    ({ subject }) => subject.type === "user" && subject.id === query.userId,
  );
  const groups = forService.filter(
    ({ subject }) => subject.type === "group" && groupIds.includes(subject.id),
  );
  const explanation: AccessExplanationItem[] = [];
  const sources: AccessSource[] = [];
  const inactiveSources: InactiveAccessSource[] = [];
  for (const permission of [...direct, ...groups]) {
    const source: AccessSource =
      permission.subject.type === "user"
        ? { kind: "direct", permissionId: permission.id }
        : { kind: "group", permissionId: permission.id, groupId: permission.subject.id };
    const state = evaluatePermission(permission, query.at);
    explanation.push({
      ...source,
      status: state === "not-started" ? "pending" : state,
      ...(permission.startsAt !== undefined ? { startsAt: permission.startsAt } : {}),
      ...(permission.expiresAt !== undefined ? { expiresAt: permission.expiresAt } : {}),
      ...(permission.revokedAt !== undefined ? { revokedAt: permission.revokedAt } : {}),
    });
    if (state === "active") sources.push(source);
    else
      inactiveSources.push({
        ...source,
        ...(permission.startsAt !== undefined ? { startsAt: permission.startsAt } : {}),
        ...(permission.expiresAt !== undefined ? { expiresAt: permission.expiresAt } : {}),
        ...(permission.revokedAt !== undefined ? { revokedAt: permission.revokedAt } : {}),
        reason: state,
      });
  }
  return {
    explanation,
    granted: sources.length > 0,
    sources,
    ...(inactiveSources.length ? { inactiveSources } : {}),
  };
};

export const calculateAccess = (config: Config, query: AccessQuery): AccessResult => {
  const result = explainAccess(config, query);
  return {
    granted: result.granted,
    sources: result.sources,
    ...(result.inactiveSources ? { inactiveSources: result.inactiveSources } : {}),
  };
};
