import { Button, Group, NativeSelect, Paper, Stack, Text, TextInput, Title } from "@mantine/core";
import { useState } from "react";
import type {
  Config,
  GrantResult,
  Permission,
  Subject,
  PermissionBounds,
  EditResult,
  PermissionState,
  RevokeResult,
} from "../app";

type Props = {
  config: Config;
  onGrant: (subject: Subject, serviceId: string, bounds?: PermissionBounds) => GrantResult;
  onEdit: (permissionId: string, bounds: PermissionBounds) => EditResult;
  permissionState: (permissionId: string) => PermissionState;
  onRemove: (permissionId: string) => void;
  onRevoke: (permissionId: string, revokedAt: string) => RevokeResult;
};

const subjectName = (subject: Subject, config: Config): string => {
  if (subject.type === "user") {
    return config.users.find(({ id }) => id === subject.id)?.name ?? subject.id;
  }
  const name = config.groups.find(({ id }) => id === subject.id)?.name ?? subject.id;
  return `Группа «${name}»`;
};

const describePermission = (permission: Permission, config: Config): string => {
  const service = config.services.find(({ id }) => id === permission.serviceId);
  return `${subjectName(permission.subject, config)}: ${service?.name ?? permission.serviceId}`;
};

const toSubject = (value: string): Subject | null => {
  const [type, id] = value.split(":");
  return (type === "user" || type === "group") && id ? { type, id } : null;
};

export const PermissionsPanel = ({
  config,
  onGrant,
  onEdit,
  permissionState,
  onRevoke,
  onRemove,
}: Props) => {
  const [editingId, setEditingId] = useState("");
  const [subjectValue, setSubjectValue] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [revokedAt, setRevokedAt] = useState("");
  const [message, setMessage] = useState("");

  const subject = toSubject(subjectValue);

  const grant = () => {
    if (!subject || !serviceId) {
      return;
    }
    const bounds = {
      ...(startsAt ? { startsAt } : {}),
      ...(expiresAt ? { expiresAt } : {}),
    };
    const result = editingId ? onEdit(editingId, bounds) : onGrant(subject, serviceId, bounds);
    setMessage(
      typeof result === "object"
        ? result.error
        : result === "exists"
          ? "Это разрешение уже выдано"
          : editingId
            ? "Срок сохранён"
            : "Разрешение выдано",
    );
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Разрешения
        </Title>
        <TextInput
          label="Момент досрочного отзыва (пусто — момент проверки)"
          type="datetime-local"
          step={60}
          data-testid="permission-revoked-at"
          value={revokedAt}
          onChange={(event) => setRevokedAt(event.currentTarget.value)}
        />
        {config.permissions.map((permission) => (
          <Group
            key={permission.id}
            justify="space-between"
            data-testid={`permission-item-${permission.id}`}
          >
            <Stack gap={2}>
              <Text>{describePermission(permission, config)}</Text>
              <Text size="sm">
                {permission.startsAt ?? "Без ограничения начала"} —{" "}
                {permission.expiresAt ?? "Без ограничения окончания"}
              </Text>
              <Text size="sm">
                {
                  {
                    active: "действует",
                    "not-started": "ещё не действует",
                    expired: "срок истёк",
                    revoked: "отозвано",
                  }[permissionState(permission.id)]
                }
              </Text>
              {permission.revokedAt && <Text size="sm">Отозвано с {permission.revokedAt}</Text>}
            </Stack>
            <Button
              variant="default"
              size="xs"
              data-testid={`permission-edit-${permission.id}`}
              onClick={() => {
                setEditingId(permission.id);
                setSubjectValue(`${permission.subject.type}:${permission.subject.id}`);
                setServiceId(permission.serviceId);
                setStartsAt(permission.startsAt ?? "");
                setExpiresAt(permission.expiresAt ?? "");
                setMessage("");
              }}
            >
              Изменить срок
            </Button>
            {(permission.startsAt || permission.expiresAt) && !permission.revokedAt && (
              <Button
                variant="default"
                size="xs"
                data-testid={`permission-revoke-${permission.id}`}
                onClick={() => {
                  const result = onRevoke(permission.id, revokedAt);
                  setMessage(typeof result === "object" ? result.error : "Разрешение отозвано");
                }}
              >
                Отозвать
              </Button>
            )}
            <Button
              variant="default"
              size="xs"
              data-testid={`permission-remove-${permission.id}`}
              onClick={() => {
                onRemove(permission.id);
                if (editingId === permission.id) setEditingId("");
              }}
            >
              Удалить
            </Button>
          </Group>
        ))}
        <Group align="flex-end">
          <NativeSelect
            disabled={!!editingId}
            label="Кому выдать"
            data-testid="permission-subject-select"
            value={subjectValue}
            onChange={(event) => setSubjectValue(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбрано" },
              ...config.users.map((user) => ({ value: `user:${user.id}`, label: user.name })),
              ...config.groups.map((group) => ({
                value: `group:${group.id}`,
                label: `Группа «${group.name}»`,
              })),
            ]}
          />
          <NativeSelect
            disabled={!!editingId}
            label="К какому сервису"
            data-testid="permission-service-select"
            value={serviceId}
            onChange={(event) => setServiceId(event.currentTarget.value)}
            data={[
              { value: "", label: "Не выбран" },
              ...config.services.map((service) => ({ value: service.id, label: service.name })),
            ]}
          />
          <TextInput
            label="Начало действия"
            type="datetime-local"
            step={60}
            data-testid="permission-starts-at"
            value={startsAt}
            onChange={(event) => setStartsAt(event.currentTarget.value)}
          />
          <TextInput
            label="Окончание действия"
            type="datetime-local"
            step={60}
            data-testid="permission-expires-at"
            value={expiresAt}
            onChange={(event) => setExpiresAt(event.currentTarget.value)}
          />
          <Button
            data-testid={editingId ? "permission-save" : "permission-add"}
            disabled={!subject || !serviceId}
            onClick={grant}
          >
            {editingId ? "Сохранить срок" : "Выдать"}
          </Button>
        </Group>
        {editingId && (
          <Button
            variant="subtle"
            onClick={() => {
              setEditingId("");
              setStartsAt("");
              setExpiresAt("");
              setMessage("");
            }}
          >
            Завершить редактирование
          </Button>
        )}
        {message && <Text data-testid="permission-message">{message}</Text>}
      </Stack>
    </Paper>
  );
};
