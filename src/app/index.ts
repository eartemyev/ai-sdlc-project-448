import { useEffect, useRef, useState } from "react";
import { explainAccess, evaluatePermission } from "../domain/access";
import type { ExplainedAccessResult, PermissionState } from "../domain/access";
import type { Config, Subject, PermissionBounds } from "../domain/model";
import { exportConfig, parseConfigFile } from "./config-file";
import {
  addPermission,
  removePermission,
  editPermission,
  preserveRevocations,
  revokePermission,
} from "./permissions";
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
export type ImportResult =
  | { ok: true; preservedRevocations?: true }
  | { ok: false; errors: string[] };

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
  /** Проверяет файл целиком, сохраняет отзывы совпадающих разрешений и применяет результат. */
  importJson: (text: string) => ImportResult;
};

// Слой приложения единственный отдаёт компонентам конфигурацию и результат расчёта и единственный
// обращается к хранилищу браузера. Момент расчёта берётся здесь, модуль расчёта часы не читает.
export const useSimulator = (): Simulator => {
  const [config, setConfig] = useState<Config>(() => loadConfig(window.localStorage));
  // Чтение файла асинхронно. На момент импорта пользователь мог отозвать разрешение.
  const latestConfig = useRef(config);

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
    latestConfig.current = next;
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
        next = addPermission(latestConfig.current, subject, serviceId, bounds);
      } catch (error) {
        return { error: (error as Error).message };
      }
      if (next === latestConfig.current) {
        return "exists";
      }
      replace(next);
      return "granted";
    },
    updatePermission: (permissionId, bounds) => {
      let next: Config;
      try {
        next = editPermission(latestConfig.current, permissionId, bounds);
      } catch (error) {
        return { error: (error as Error).message };
      }
      if (next === latestConfig.current) return "exists";
      replace(next);
      return "updated";
    },
    removePermission: (permissionId) =>
      replace(removePermission(latestConfig.current, permissionId)),
    revokePermission: (permissionId, revokedAt = "") => {
      let next: Config;
      try {
        next = revokePermission(latestConfig.current, permissionId, revokedAt || evaluationTime);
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
      const merged = preserveRevocations(latestConfig.current, result.config);
      if (!merged.ok) return merged;
      replace(merged.config);
      return merged.preservedRevocations ? { ok: true, preservedRevocations: true } : { ok: true };
    },
  };
};
