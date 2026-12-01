import { Container, List, NativeSelect, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { useState } from "react";
import { useSimulator } from "../app";
import type { AccessSource, Config } from "../app";
import { ConfigTransfer } from "./ConfigTransfer";
import { PermissionsPanel } from "./PermissionsPanel";

const describeSource = (source: AccessSource, config: Config): string => {
  if (source.kind === "direct") {
    return "Прямое разрешение";
  }
  const group = config.groups.find((candidate) => candidate.id === source.groupId);
  return `Группа «${group?.name ?? source.groupId}»`;
};

export const App = () => {
  const {
    config,
    checkAccess,
    grantPermission,
    revokePermission,
    removePermission,
    updatePermission,
    permissionState,
    exportJson,
    importPreview,
    importErrors,
    prepareImport,
    cancelImport,
    confirmImport,
    evaluationTime,
    setEvaluationTime,
    evaluationError,
  } = useSimulator();
  const [permissionsEditorVersion, setPermissionsEditorVersion] = useState(0);
  const [selectedUserId, setUserId] = useState("");
  const [selectedServiceId, setServiceId] = useState("");
  const [selectedGroupId, setGroupId] = useState("");
  const groupId = config.groups.some((group) => group.id === selectedGroupId)
    ? selectedGroupId
    : "";
  const visibleUsers = config.users.filter((user) => !groupId || user.groupIds.includes(groupId));
  const userId = visibleUsers.some((user) => user.id === selectedUserId) ? selectedUserId : "";
  const serviceId = config.services.some((service) => service.id === selectedServiceId)
    ? selectedServiceId
    : "";

  // Удаляем недопустимый выбор до расчёта, в том числе после замены конфигурации импортом.
  if (selectedGroupId !== groupId) setGroupId(groupId);
  if (selectedUserId !== userId) setUserId(userId);
  if (selectedServiceId !== serviceId) setServiceId(serviceId);

  const result = userId && serviceId ? checkAccess(userId, serviceId) : null;

  return (
    <Container size="sm" py="xl">
      <Stack gap="md">
        <Title order={1}>Симулятор политик доступа</Title>
        <NativeSelect
          label="Группа"
          data-testid="group-filter"
          value={groupId}
          onChange={(event) => {
            const nextGroupId = event.currentTarget.value;
            setGroupId(nextGroupId);
            if (
              !config.users.some(
                (user) =>
                  user.id === userId && (!nextGroupId || user.groupIds.includes(nextGroupId)),
              )
            ) {
              setUserId("");
            }
          }}
          data={[
            { value: "", label: "Все группы" },
            ...config.groups.map((group) => ({ value: group.id, label: group.name })),
          ]}
        />
        <NativeSelect
          label="Сотрудник"
          description={
            groupId && visibleUsers.length === 0 ? "В группе нет сотрудников" : undefined
          }
          data-testid="user-select"
          value={userId}
          onChange={(event) => setUserId(event.currentTarget.value)}
          data={[
            { value: "", label: "Не выбран" },
            ...visibleUsers.map((user) => ({ value: user.id, label: user.name })),
          ]}
        />
        <NativeSelect
          label="Сервис"
          data-testid="service-select"
          value={serviceId}
          onChange={(event) => setServiceId(event.currentTarget.value)}
          data={[
            { value: "", label: "Не выбран" },
            ...config.services.map((service) => ({ value: service.id, label: service.name })),
          ]}
        />
        <TextInput
          label="Момент проверки"
          type="datetime-local"
          step={60}
          data-testid="evaluation-time"
          value={evaluationTime}
          onChange={(event) => setEvaluationTime(event.currentTarget.value)}
          error={!!evaluationError}
        />
        {evaluationError && (
          <Text c="red" role="alert" data-testid="evaluation-error">
            {evaluationError}
          </Text>
        )}
        <Paper withBorder p="md">
          <Text data-testid="access-result" fw={600}>
            {evaluationError
              ? evaluationError
              : result === null
                ? "Выберите сотрудника и сервис"
                : result.granted
                  ? "Доступ есть"
                  : "Доступа нет"}
          </Text>
          {result?.granted && (
            <List data-testid="access-sources" mt="sm">
              {result.sources.map((source) => (
                <List.Item key={source.permissionId}>{describeSource(source, config)}</List.Item>
              ))}
            </List>
          )}
          {userId && serviceId && (
            <Stack data-testid="access-explanation" gap="xs" mt="sm">
              <Text fw={600}>Объяснение доступа</Text>
              {evaluationError ? (
                <Text c="red">{evaluationError}</Text>
              ) : result?.explanation.length === 0 ? (
                <Text>Разрешений для этой пары нет</Text>
              ) : (
                <List>
                  {result?.explanation.map((source) => (
                    <List.Item
                      key={source.permissionId}
                      data-testid={`explanation-item-${source.permissionId}`}
                      data-status={source.status}
                    >
                      {describeSource(source, config)}
                      {source.kind === "direct"
                        ? ` сотрудника «${config.users.find(({ id }) => id === userId)?.name ?? userId}»`
                        : ""}
                      :{" "}
                      {
                        {
                          active: "действует",
                          pending: "ещё не началось",
                          expired: "истекло",
                          revoked: "отозвано",
                        }[source.status]
                      }
                      {source.startsAt !== undefined && `; Начало ${source.startsAt}`}
                      {source.expiresAt !== undefined && `; Окончание ${source.expiresAt}`}
                      {source.revokedAt !== undefined && `; Отзыв с ${source.revokedAt}`}
                    </List.Item>
                  ))}
                </List>
              )}
            </Stack>
          )}
        </Paper>
        <PermissionsPanel
          key={permissionsEditorVersion}
          config={config}
          onGrant={grantPermission}
          onRevoke={revokePermission}
          onRemove={removePermission}
          onEdit={updatePermission}
          permissionState={permissionState}
        />
        <ConfigTransfer
          exportJson={exportJson}
          preview={importPreview}
          errors={importErrors}
          onPrepare={prepareImport}
          onCancel={cancelImport}
          onConfirm={() => {
            const result = confirmImport();
            if (result) setPermissionsEditorVersion((version) => version + 1);
            return result;
          }}
        />
      </Stack>
    </Container>
  );
};
