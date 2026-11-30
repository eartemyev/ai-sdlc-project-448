import { useEffect, useState } from "react";
import { explainAccess, evaluatePermission } from "../domain/access";
import type { ExplainedAccessResult, PermissionState } from "../domain/access";
import type { Config, Subject, PermissionBounds } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import { addPermission, removePermission, editPermission, revokePermission } from "./permissions";
import { localMinute, parseLocalMinute } from "./local-time";
import { loadConfig, saveConfig } from "./storage";

export type {
  AccessResult,
  AccessSource,
  AccessExplanationItem,
  ExplainedAccessResult,
  PermissionState,
} from "../domain/access";
export type {
  Config,
  Group,
  Permission,
  PermissionBounds,
  Service,
  Subject,
  User,
} from "../domain/model";

export type GrantResult = "granted" | "exists" | { error: string };
export type EditResult = "updated" | "exists" | { error: string };
export type RevokeResult = "revoked" | { error: string };
export type ImportResult = { ok: true } | { ok: false; errors: string[] };

export type Simulator = {
  config: Config;
  evaluationTime: string;
  setEvaluationTime: (value: string) => void;
  evaluationError: string | null;
  permissionState: (permissionId: string) => PermissionState;
  checkAccess: (userId: string, serviceId: string) => ExplainedAccessResult | null;
  grantPermission: (subject: Subject, serviceId: string, bounds?: PermissionBounds) => GrantResult;
  updatePermission: (permissionId: string, bounds: PermissionBounds) => EditResult;
  removePermission: (permissionId: string) => void;
  revokePermission: (permissionId: string, revokedAt?: string) => RevokeResult;
  /** Текст файла экспорта для текущей конфигурации. */
  exportJson: () => string;
  /** Проверяет файл целиком. При ошибке конфигурация не меняется, при успехе заменяется и сохраняется. */
  importJson: (text: string) => ImportResult;
};

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [config, setConfig] = useState<Config>(() => loadConfig(window.localStorage));

  const [evaluationTime, setEvaluationTime] = useState(() => localMinute(new Date()));
  const evaluationAt = parseLocalMinute(evaluationTime);
  const evaluationError = evaluationAt
    ? null
    : "Укажите существующие локальные дату и время до минуты";
  const [currentTime, setCurrentTime] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const now = new Date();
      setCurrentTime(now);
      timer = setTimeout(refresh, 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()));
    };
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, []);

  const replace = (next: Config): void => {
    setConfig(next);
    saveConfig(window.localStorage, next);
  };

  return {
    config,
    evaluationTime,
    setEvaluationTime,
    evaluationError,
    permissionState: (permissionId) =>
      evaluatePermission(
        config.permissions.find(({ id }) => id === permissionId) ?? {},
        currentTime,
      ),
    checkAccess: (userId, serviceId) =>
      evaluationAt ? explainAccess(config, { userId, serviceId, at: evaluationAt }) : null,
    grantPermission: (subject, serviceId, bounds) => {
      let next: Config;
      try {
        next = addPermission(config, subject, serviceId, bounds);
      } catch (error) {
        return { error: (error as Error).message };
      }
      if (next === config) {
        return "exists";
      }
      replace(next);
      return "granted";
    },
    updatePermission: (permissionId, bounds) => {
      let next: Config;
      try {
        next = editPermission(config, permissionId, bounds);
      } catch (error) {
        return { error: (error as Error).message };
      }
      if (next === config) return "exists";
      replace(next);
      return "updated";
    },
    removePermission: (permissionId) => replace(removePermission(config, permissionId)),
    revokePermission: (permissionId, revokedAt = "") => {
      let next: Config;
      try {
        next = revokePermission(config, permissionId, revokedAt || evaluationTime);
      } catch (error) {
        return { error: (error as Error).message };
      }
      replace(next);
      return "revoked";
    },
    exportJson: () => exportConfig(config),
    importJson: (text) => {
      const result = parseConfigFile(text);
      if (!result.ok) {
        return result;
      }
      replace(result.config);
      return { ok: true };
    },
  };
};
