import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const pickAccess = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

const upload = async (text: string) => {
  const file = new File([text], "config.json", { type: "application/json" });
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
};

describe("редактирование разрешений", () => {
  it("показывает все разрешения конфигурации", () => {
    renderApp();

    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Борис Каримов");
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Репозиторий");
  });

  it("добавляет разрешение, и расчёт сразу его учитывает", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));
    await pickAccess("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
  });

  it("сообщает о повторной выдаче и не создаёт дубль", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Анна Белова");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("уже выдано");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
  });

  it("отзыв одного разрешения сохраняет независимый источник доступа", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p1"));
    await pickAccess("Анна Белова", "Учёт");

    expect(screen.queryByTestId("permission-item-p1")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Бухгалтерия»");
    expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
  });

  it("изменения переживают перезагрузку страницы", async () => {
    const first = renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p3"));
    first.unmount();
    renderApp();

    expect(screen.queryByTestId("permission-item-p3")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(4);
  });
});

describe("импорт конфигурации", () => {
  const imported = {
    ...seedConfig,
    permissions: [seedConfig.permissions[4]],
  };

  it("оставляет доступ, файл экспорта и хранилище прежними при отмене и перезагрузке", async () => {
    localStorage.setItem(STORAGE_KEY, exportConfig(seedConfig));
    localStorage.setItem("other", "значение другого приложения");
    const first = renderApp();
    const events = userEvent.setup();
    const selectAccess = () => pickAccess("Борис Каримов", "Репозиторий");
    await selectAccess();
    const access = screen.getByTestId("access-result").textContent;
    expect(access).toBe("Доступ есть");
    const snapshot = () => ({
      access: screen.getByTestId("access-result").textContent,
      file: decodeURIComponent(
        screen.getByTestId("export-link").getAttribute("href")!.split(",")[1],
      ),
      storage: Object.entries(localStorage),
    });
    const before = snapshot();

    await upload(exportConfig(imported));
    const preview = await screen.findByTestId("import-preview");
    expect(within(preview).getByTestId("import-preview-removed-p3")).toBeInTheDocument();
    expect(snapshot()).toEqual(before);
    await events.click(within(preview).getByTestId("import-cancel"));
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(snapshot()).toEqual(before);

    await upload(exportConfig(imported));
    await screen.findByTestId("import-preview");
    first.unmount();
    renderApp();
    await selectAccess();
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(snapshot()).toEqual(before);
  });

  it("показывает точные различия по ID и меняет доступ по подтверждению", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Вера Лисицына");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));
    await events.click(screen.getByTestId("permission-remove-p5"));
    await pickAccess("Борис Каримов", "Репозиторий");
    const incoming = {
      ...seedConfig,
      permissions: seedConfig.permissions.map((permission) =>
        permission.id === "p3" ? { ...permission, serviceId: "mail" } : permission,
      ),
    };
    await upload(exportConfig(incoming));

    const preview = await screen.findByTestId("import-preview");
    expect(
      within(preview)
        .getAllByTestId(/^import-preview-(added|removed|changed|kept)-/)
        .map((row) => row.dataset.testid)
        .sort(),
    ).toEqual([
      "import-preview-added-p5",
      "import-preview-changed-p3",
      "import-preview-removed-p6",
    ]);
    expect(within(preview).getByTestId("import-cancel")).toBeEnabled();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");

    await events.click(within(preview).getByTestId("import-confirm"));
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.getByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(incoming));
    expect(decodeURIComponent(screen.getByTestId("export-link").getAttribute("href")!)).toBe(
      `data:application/json;charset=utf-8,${exportConfig(incoming)}`,
    );
  });

  it.each([
    [seedConfig, "import-preview-empty", "Конфигурация совпадает с текущей"],
    [
      { ...seedConfig, users: seedConfig.users.map((user) => ({ ...user, name: "Другое имя" })) },
      "import-preview",
      "Конфигурация изменится",
    ],
  ] as const)(
    "показывает совпадение или общее изменение без строк разрешений",
    async (file, testId, text) => {
      renderApp();
      await upload(exportConfig(file));
      const preview = await screen.findByTestId("import-preview");
      expect(screen.getByTestId(testId)).toHaveTextContent(text);
      expect(
        within(preview).queryAllByTestId(/^import-preview-(added|removed|changed|kept)-/),
      ).toEqual([]);
      expect(within(preview).getByTestId("import-confirm")).toBeEnabled();
      expect(within(preview).getByTestId("import-cancel")).toBeEnabled();
    },
  );

  it("применяет показанное удаление единственного источника доступа", async () => {
    renderApp();
    await pickAccess("Борис Каримов", "Репозиторий");
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);

    await upload(exportConfig(imported));
    const preview = await screen.findByTestId("import-preview");
    expect(within(preview).getByTestId("import-preview-removed-p3")).toBeVisible();
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);

    await userEvent.setup().click(within(preview).getByTestId("import-confirm"));
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.getByTestId("import-status")).toHaveTextContent(/^Конфигурация заменена$/);
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
    expect(decodeURIComponent(screen.getByTestId("export-link").getAttribute("href")!)).toBe(
      `data:application/json;charset=utf-8,${exportConfig(imported)}`,
    );

    const items = screen.getAllByTestId(/^permission-item-/);
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText(/Поддержка/)).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(imported));
  });

  it("отвергает некорректный файл, показывает причину и не меняет конфигурацию", async () => {
    renderApp();
    const broken = JSON.parse(exportConfig(seedConfig));
    broken.permissions[0].serviceId = "vault";
    await upload(JSON.stringify(broken));

    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: нет сервиса «vault»",
    );
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("заменяет предпросмотр ошибкой проверки и позволяет повторно выбрать тот же файл", async () => {
    renderApp();
    const events = userEvent.setup();
    const input = screen.getByTestId("import-input");
    const valid = new File([exportConfig(imported)], "valid.json", { type: "application/json" });
    await events.upload(input, valid);
    await events.click(await screen.findByTestId("import-cancel"));
    await events.upload(input, valid);
    await screen.findByTestId("import-preview");

    await upload("{oops");
    expect(await screen.findByTestId("import-error")).toHaveTextContent("Файл не разбирается");
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();

    await events.upload(input, valid);
    const preview = await screen.findByTestId("import-preview");
    expect(within(preview).getByTestId("import-confirm")).toBeEnabled();
    expect(within(preview).getByTestId("import-cancel")).toBeEnabled();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  });

  it("оставляет предпросмотр последнего выбранного файла при обратном порядке чтений", async () => {
    renderApp();
    const first = new File([], "first.json", { type: "application/json" });
    let finishFirst!: (text: string) => void;
    vi.spyOn(first, "text").mockImplementation(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    );
    await userEvent.setup().upload(screen.getByTestId("import-input"), first);
    await upload(exportConfig(imported));
    expect(await screen.findByTestId("import-preview-removed-p3")).toBeInTheDocument();
    await act(async () => finishFirst(exportConfig(seedConfig)));
    expect(screen.getByTestId("import-preview-removed-p3")).toBeInTheDocument();
    expect(screen.queryByTestId("import-preview-empty")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });

  it("убирает прежний статус при новом выборе и показывает ошибку чтения", async () => {
    renderApp();
    const events = userEvent.setup();
    await upload(exportConfig(imported));
    await events.click(await screen.findByTestId("import-confirm"));
    expect(screen.getByTestId("import-status")).toBeInTheDocument();
    const before = Object.entries(localStorage);

    const broken = new File([], "unreadable.json", { type: "application/json" });
    let failReading!: (error: Error) => void;
    vi.spyOn(broken, "text").mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          failReading = reject;
        }),
    );
    await events.upload(screen.getByTestId("import-input"), broken);
    expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
    await act(async () => failReading(new Error("Чтение недоступно")));
    expect(screen.getByTestId("import-error")).toHaveTextContent("Не удалось прочитать файл");
    expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
    expect(Object.entries(localStorage)).toEqual(before);
  });
});

describe("экспорт конфигурации", () => {
  it("отдаёт текущую конфигурацию для скачивания в формате файла импорта", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p5"));

    const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
    const expected = {
      ...seedConfig,
      permissions: seedConfig.permissions.slice(0, 4),
    };
    expect(decodeURIComponent(href)).toBe(
      `data:application/json;charset=utf-8,${exportConfig(expected)}`,
    );
    expect(screen.getByTestId("export-link")).toHaveAttribute(
      "download",
      "access-policy-config.json",
    );
  });
});

it("ошибка границы отклоняет весь импорт и сохраняет прежний текст хранилища", async () => {
  const before = exportConfig(seedConfig);
  localStorage.setItem(STORAGE_KEY, before);
  renderApp();
  const broken = JSON.parse(before);
  broken.permissions[1].expiresAt = "2026-02-30T09:00";
  broken.permissions[0].serviceId = "mail";
  await upload(JSON.stringify(broken));
  expect(await screen.findByTestId("import-error")).toHaveTextContent(
    /permissions\[1\].*expiresAt/,
  );
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("Учёт");
  expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(5);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
});

it.each(["user:anna", "group:accounting"])(
  "выдаёт временное %s рядом с постоянным через форму",
  async (subject) => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
    await events.selectOptions(screen.getByTestId("permission-service-select"), "ledger");
    const start = screen.getByTestId("permission-starts-at");
    const end = screen.getByTestId("permission-expires-at");
    expect(start).toHaveAttribute("type", "datetime-local");
    expect(start).toHaveAttribute("step", "60");
    expect(end).toHaveAttribute("type", "datetime-local");
    expect(end).toHaveAttribute("step", "60");
    fireEvent.change(start, { target: { value: "2026-03-01T09:00" } });
    fireEvent.change(end, { target: { value: "2026-03-01T10:00" } });
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Разрешение выдано$/);
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(6);
    const saved = localStorage.getItem(STORAGE_KEY);
    expect(JSON.parse(saved!).permissions[5]).toMatchObject({
      startsAt: "2026-03-01T09:00",
      expiresAt: "2026-03-01T10:00",
    });
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent(
      /^Это разрешение уже выдано$/,
    );
    fireEvent.change(end, { target: { value: "2026-03-01T08:00" } });
    await events.click(screen.getByTestId("permission-add"));
    expect(screen.getByTestId("permission-message")).toHaveTextContent(/expiresAt/);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  },
);

it("редактирует выбранную запись, очищает срок и сохраняет независимый источник при отзыве", async () => {
  const config = structuredClone(seedConfig);
  Object.assign(config.permissions[0], {
    startsAt: "2026-03-01T09:00",
    expiresAt: "2026-03-01T10:00",
  });
  localStorage.setItem(STORAGE_KEY, exportConfig(config));
  renderApp();
  const events = userEvent.setup();
  await events.click(screen.getByTestId("permission-edit-p1"));
  expect(screen.getByTestId("permission-starts-at")).toHaveValue("2026-03-01T09:00");
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-03-01T11:00" },
  });
  await events.click(screen.getByTestId("permission-save"));
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("2026-03-01T11:00");
  fireEvent.change(screen.getByTestId("permission-starts-at"), { target: { value: "" } });
  fireEvent.change(screen.getByTestId("permission-expires-at"), { target: { value: "" } });
  await events.click(screen.getByTestId("permission-save"));
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("Без ограничения");
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).permissions.slice(1)).toEqual(
    config.permissions.slice(1),
  );
  await events.click(screen.getByTestId("permission-remove-p1"));
  await pickAccess("anna", "ledger");
  expect(screen.queryByTestId("permission-item-p1")).not.toBeInTheDocument();
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Бухгалтерия");
});

it("список обновляет состояние на границе текущей минуты", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T10:00:42"));
  const config = structuredClone(seedConfig);
  Object.assign(config.permissions[0], { expiresAt: "2026-03-01T10:00" });
  localStorage.setItem(STORAGE_KEY, exportConfig(config));
  const view = renderApp();
  try {
    expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("действует");
    act(() => {
      vi.advanceTimersByTime(18000);
    });
    expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("срок истёк");
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

it("завершает редактирование при импорте с повторным ID другого получателя", async () => {
  const view = renderApp();
  const events = userEvent.setup();
  await events.click(screen.getByTestId("permission-edit-p1"));
  fireEvent.change(screen.getByTestId("permission-starts-at"), {
    target: { value: "2026-03-01T09:00" },
  });
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-03-01T10:00" },
  });
  const imported = structuredClone(seedConfig);
  imported.permissions[0] = {
    id: "p1",
    subject: { type: "user", id: "boris" },
    serviceId: "mail",
    expiresAt: "2026-04-01T12:00",
  };
  await upload(exportConfig(imported));
  await userEvent.setup().click(await screen.findByTestId("import-confirm"));
  await screen.findByTestId("import-status");

  expect(screen.queryByTestId("permission-save")).not.toBeInTheDocument();
  expect(screen.getByTestId("permission-subject-select")).toHaveValue("");
  expect(screen.getByTestId("permission-service-select")).toHaveValue("");
  expect(screen.getByTestId("permission-starts-at")).toHaveValue("");
  expect(screen.getByTestId("permission-expires-at")).toHaveValue("");
  expect(screen.getByTestId("permission-add")).toBeDisabled();
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("Борис Каримов: Почта");
  await events.click(screen.getByTestId("permission-add"));
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(
    JSON.parse(exportConfig(imported)),
  );

  await events.click(screen.getByTestId("permission-edit-p1"));
  expect(screen.getByTestId("permission-subject-select")).toHaveValue("user:boris");
  expect(screen.getByTestId("permission-service-select")).toHaveValue("mail");
  expect(screen.getByTestId("permission-expires-at")).toHaveValue("2026-04-01T12:00");
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-04-01T13:00" },
  });
  await events.click(screen.getByTestId("permission-save"));
  imported.permissions[0].expiresAt = "2026-04-01T13:00";
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(
    JSON.parse(exportConfig(imported)),
  );
  view.unmount();
  renderApp();
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("Борис Каримов: Почта");
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("2026-04-01T13:00");
});

it.each([
  ["user:anna", "permission-starts-at", "startsAt", "expiresAt"],
  ["user:anna", "permission-expires-at", "expiresAt", "startsAt"],
  ["group:accounting", "permission-starts-at", "startsAt", "expiresAt"],
  ["group:accounting", "permission-expires-at", "expiresAt", "startsAt"],
])("выдаёт %s через форму только с %s", async (subject, field, present, absent) => {
  const view = renderApp();
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("permission-subject-select"), subject);
  await events.selectOptions(screen.getByTestId("permission-service-select"), "ledger");
  fireEvent.change(screen.getByTestId(field), {
    target: { value: "2026-03-01T09:00" },
  });
  await events.click(screen.getByTestId("permission-add"));

  expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Разрешение выдано$/);
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!);
  const permission = saved.permissions[5];
  const [type, id] = subject.split(":");
  expect(saved.permissions).toHaveLength(6);
  expect(permission).toMatchObject({
    subject: { type, id },
    serviceId: "ledger",
    [present]: "2026-03-01T09:00",
  });
  expect(permission).not.toHaveProperty(absent);
  expect(saved.permissions.slice(0, 5)).toEqual(seedConfig.permissions);
  const exported = JSON.parse(
    decodeURIComponent(
      screen.getByTestId("export-link").getAttribute("href")!.split("charset=utf-8,")[1],
    ),
  );
  expect(exported).toEqual(saved);
  view.unmount();
  renderApp();
  expect(screen.getByTestId(`permission-item-${permission.id}`)).toHaveTextContent(
    "2026-03-01T09:00",
  );
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(saved);
});

it("сохраняет редактирование и введённые границы при отклонённом импорте", async () => {
  renderApp();
  const events = userEvent.setup();
  await events.click(screen.getByTestId("permission-edit-p1"));
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-03-01T10:00" },
  });
  await upload("{oops");
  await screen.findByTestId("import-error");

  expect(screen.getByTestId("permission-save")).toBeEnabled();
  expect(screen.getByTestId("permission-subject-select")).toHaveValue("user:anna");
  expect(screen.getByTestId("permission-service-select")).toHaveValue("ledger");
  expect(screen.getByTestId("permission-expires-at")).toHaveValue("2026-03-01T10:00");
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  await events.click(screen.getByTestId("permission-save"));
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent("2026-03-01T10:00");
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).permissions).toEqual([
    { ...seedConfig.permissions[0], expiresAt: "2026-03-01T10:00" },
    ...seedConfig.permissions.slice(1),
  ]);
});
