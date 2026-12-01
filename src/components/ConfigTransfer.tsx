import { Alert, Button, Group, List, Paper, Stack, Text, Title } from "@mantine/core";
import { useRef, useState } from "react";
import type { ConfirmedImport, ImportPreview } from "../app";

type Props = {
  exportJson: () => string;
  preview: ImportPreview | null;
  errors: string[];
  onPrepare: (text: string) => void;
  onCancel: () => void;
  onConfirm: () => ConfirmedImport | null;
};

const rowLabels = {
  added: "Добавится разрешение",
  removed: "Удалится разрешение",
  changed: "Изменится разрешение",
  kept: "Сохранится отзыв разрешения",
};

const fieldLabels = {
  subjectType: "Тип субъекта",
  subjectId: "ID субъекта",
  serviceId: "Сервис",
  startsAt: "Начало срока",
  expiresAt: "Окончание срока",
  revokedAt: "Момент отзыва",
};

export const ConfigTransfer = ({
  exportJson,
  preview,
  errors,
  onPrepare,
  onCancel,
  onConfirm,
}: Props) => {
  const [confirmed, setConfirmed] = useState<ConfirmedImport | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const lastSelection = useRef(0);
  const importErrors = readFailed ? ["Не удалось прочитать файл"] : errors;

  const handleFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }
    const selection = ++lastSelection.current;
    setConfirmed(null);
    setReadFailed(false);
    onCancel();
    let text: string;
    try {
      text = await file.text();
    } catch {
      if (selection === lastSelection.current) setReadFailed(true);
      return;
    }
    if (selection === lastSelection.current) onPrepare(text);
  };

  return (
    <Paper withBorder p="md">
      <Stack gap="sm">
        <Title order={2} size="h3">
          Конфигурация
        </Title>
        <Group>
          <Button
            component="a"
            variant="default"
            data-testid="export-link"
            download="access-policy-config.json"
            href={`data:application/json;charset=utf-8,${encodeURIComponent(exportJson())}`}
          >
            Экспортировать
          </Button>
          <input
            type="file"
            accept=".json,application/json"
            aria-label="Импортировать конфигурацию"
            data-testid="import-input"
            onChange={(event) => {
              void handleFile(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
          />
        </Group>
        {preview && (
          <Stack data-testid="import-preview" gap="xs">
            <Title order={3} size="h4">
              Предпросмотр импорта
            </Title>
            {preview.rows.length > 0 ? (
              <List>
                {preview.rows.map((row) => (
                  <List.Item key={row.id} data-testid={`import-preview-${row.kind}-${row.id}`}>
                    {rowLabels[row.kind]} «{row.id}»{row.kind === "kept" && ` с ${row.revokedAt}`}
                    {"fields" in row &&
                      row.fields.map(({ field, before, after }) => (
                        <Text key={field} size="sm">
                          {fieldLabels[field]} меняется с «{before ?? "не задано"}» на «
                          {after ?? "не задано"}»
                        </Text>
                      ))}
                  </List.Item>
                ))}
              </List>
            ) : preview.empty ? (
              <Text data-testid="import-preview-empty">Конфигурация совпадает с текущей</Text>
            ) : (
              <Text>Конфигурация изменится</Text>
            )}
            <Group>
              <Button data-testid="import-confirm" onClick={() => setConfirmed(onConfirm())}>
                Подтвердить импорт
              </Button>
              <Button variant="default" data-testid="import-cancel" onClick={onCancel}>
                Отменить
              </Button>
            </Group>
          </Stack>
        )}
        {confirmed && (
          <Text component="output" data-testid="import-status">
            Конфигурация заменена
            {confirmed.preservedRevocations && ". Сохранены ранее заданные отзывы"}
          </Text>
        )}
        {importErrors.length > 0 && (
          <Alert
            color="red"
            title="Файл не принят, конфигурация осталась прежней"
            data-testid="import-error"
          >
            <List>
              {importErrors.map((error) => (
                <List.Item key={error}>{error}</List.Item>
              ))}
            </List>
          </Alert>
        )}
      </Stack>
    </Paper>
  );
};
