import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import type { Config } from "../app";
import { exportConfig } from "../app/config-file";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

const bounds = { startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T10:00" };
const config: Config = {
  users: [{ id: "one", name: "Сотрудник", groupIds: ["north", "other"] }],
  groups: [
    { id: "north", name: "Северная" },
    { id: "other", name: "Другая" },
  ],
  services: [{ id: "service", name: "Сервис" }],
  permissions: [
    { id: "temporary", subject: { type: "user", id: "one" }, serviceId: "service", ...bounds },
  ],
};
const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );
const load = (value = config) => {
  localStorage.setItem(STORAGE_KEY, exportConfig(value));
  return renderApp();
};
const pick = () => {
  fireEvent.change(screen.getByTestId("user-select"), { target: { value: "one" } });
  fireEvent.change(screen.getByTestId("service-select"), { target: { value: "service" } });
};
const time = (value: string) =>
  fireEvent.change(screen.getByTestId("evaluation-time"), { target: { value } });

const uploadConfig = async (value: Config) => {
  const file = new File([exportConfig(value)], "config.json", { type: "application/json" });
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
};

it("немедленно пересчитывает пять минут интервала и убирает устаревший ответ при очистке", () => {
  load();
  pick();
  const before = localStorage.getItem(STORAGE_KEY);
  const exported = screen.getByTestId("export-link").getAttribute("href");
  expect(screen.getByTestId("evaluation-time")).toHaveAttribute("type", "datetime-local");
  expect(screen.getByTestId("evaluation-time")).toHaveAttribute("step", "60");
  for (const [minute, granted] of [
    ["08:59", false],
    ["09:00", true],
    ["09:30", true],
    ["10:00", true],
    ["10:01", false],
  ] as const) {
    time(`2026-03-01T${minute}`);
    expect(screen.getByTestId("access-result")).toHaveTextContent(
      granted ? /^Доступ есть$/ : /^Доступа нет$/,
    );
    expect(!!screen.queryByTestId("access-sources")).toBe(granted);
  }
  time("2026-03-01T09:30");
  time("");
  expect(screen.getByTestId("evaluation-error")).toHaveTextContent(/дату и время/);
  expect(screen.getByTestId("access-result")).not.toHaveTextContent(/^Доступ есть$/);
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
  expect(screen.getByTestId("export-link")).toHaveAttribute("href", exported);
});

it("называет временную группу и отдельно объясняет отказ, сохраняя фильтр и выбор", () => {
  load({
    ...config,
    permissions: [{ ...config.permissions[0], subject: { type: "group", id: "north" } }],
  });
  fireEvent.change(screen.getByLabelText("Группа"), { target: { value: "other" } });
  pick();
  time("2026-03-01T09:30");
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Северная»");
  for (const [moment, reason] of [
    ["2026-03-01T08:59", "ещё не началось"],
    ["2026-03-01T10:01", "истекло"],
  ]) {
    time(moment);
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-explanation")).toHaveTextContent("Группа «Северная»");
    expect(screen.getByTestId("access-explanation")).toHaveTextContent(reason);
    expect(screen.getByTestId("access-explanation")).toHaveTextContent(bounds.startsAt);
    expect(screen.getByTestId("access-explanation")).toHaveTextContent(bounds.expiresAt);
    expect(screen.getByLabelText("Группа")).toHaveValue("other");
    expect(screen.getByTestId("user-select")).toHaveValue("one");
    expect(screen.getByTestId("service-select")).toHaveValue("service");
  }
});

it("сохраняет строки постоянного и временного разрешений после истечения временного", () => {
  const permanent = {
    id: "permanent",
    subject: { type: "user" as const, id: "one" },
    serviceId: "service",
  };
  load({ ...config, permissions: [permanent, config.permissions[0]] });
  pick();
  time("2026-03-01T09:30");
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
  expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
  const explanation = screen.getByTestId("access-explanation");
  expect(within(explanation).getAllByTestId(/^explanation-item-/)).toHaveLength(2);
  expect(within(explanation).getByTestId("explanation-item-permanent")).toHaveAttribute(
    "data-status",
    "active",
  );
  expect(within(explanation).getByTestId("explanation-item-permanent")).toHaveTextContent(
    "действует",
  );
  expect(within(explanation).getByTestId("explanation-item-temporary")).toHaveAttribute(
    "data-status",
    "active",
  );
  expect(within(explanation).getByTestId("explanation-item-temporary")).toHaveTextContent(
    "действует",
  );
  time("2026-03-01T10:01");
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
  expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  const updatedExplanation = screen.getByTestId("access-explanation");
  expect(within(updatedExplanation).getAllByTestId(/^explanation-item-/)).toHaveLength(2);
  expect(within(updatedExplanation).getByTestId("explanation-item-permanent")).toHaveAttribute(
    "data-status",
    "active",
  );
  expect(within(updatedExplanation).getByTestId("explanation-item-permanent")).toHaveTextContent(
    "действует",
  );
  expect(within(updatedExplanation).getByTestId("explanation-item-temporary")).toHaveAttribute(
    "data-status",
    "expired",
  );
  expect(within(updatedExplanation).getByTestId("explanation-item-temporary")).toHaveTextContent(
    "истекло",
  );
  expect(updatedExplanation).toHaveTextContent("Сотрудник");
});

it("текущая минута меняет список, оставляя выбранный момент и расчёт прежними", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T10:00:42"));
  const view = load();
  try {
    pick();
    time("2026-03-01T09:30");
    expect(screen.getByTestId("permission-item-temporary")).toHaveTextContent("действует");
    act(() => {
      vi.advanceTimersByTime(18000);
    });
    expect(screen.getByTestId("permission-item-temporary")).toHaveTextContent("срок истёк");
    expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-01T09:30");
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
    expect(screen.getByTestId("access-sources")).toBeInTheDocument();
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});

it("принимает старый файл через import-input и сохраняет прежние источники в 2020 и 2040", async () => {
  load();
  pick();
  const oldConfig: Config = {
    ...config,
    permissions: [
      { id: "old-direct", subject: { type: "user", id: "one" }, serviceId: "service" },
      { id: "old-group", subject: { type: "group", id: "north" }, serviceId: "service" },
    ],
  };
  await userEvent
    .setup()
    .upload(
      screen.getByTestId("import-input"),
      new File([exportConfig(oldConfig)], "old.json", { type: "application/json" }),
    );
  await userEvent.setup().click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent(/^Конфигурация заменена$/);
  for (const value of ["2020-01-01T00:00", "2040-01-01T00:00"]) {
    time(value);
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
    const explanation = screen.getByTestId("access-explanation");
    const rows = within(explanation).getAllByTestId(/^explanation-item-/);
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual(["active", "active"]);
    expect(explanation).not.toHaveTextContent(/Начало|Окончание|Отзыв с|\d{4}-\d{2}-\d{2}/);
    expect(screen.getByTestId("explanation-item-old-direct")).toHaveTextContent(
      "Прямое разрешение",
    );
    expect(screen.getByTestId("explanation-item-old-group")).toHaveTextContent("Группа «Северная»");
    const sources = screen.getByTestId("access-sources");
    expect(within(sources).getAllByRole("listitem")).toHaveLength(2);
    expect(sources).toHaveTextContent("Прямое разрешение");
    expect(sources).toHaveTextContent("Группа «Северная»");
  }
  expect(screen.queryAllByTestId(/^permission-revoke-/)).toHaveLength(0);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ version: 1, ...oldConfig });
  expect(screen.getByTestId("export-link")).toBeInTheDocument();
  expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
});

it("пустые границы формы выдают постоянное разрешение в 2020 и 2040", () => {
  load({ ...config, permissions: [] });
  pick();
  fireEvent.change(screen.getByTestId("permission-subject-select"), {
    target: { value: "user:one" },
  });
  fireEvent.change(screen.getByTestId("permission-service-select"), {
    target: { value: "service" },
  });
  fireEvent.click(screen.getByTestId("permission-add"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Разрешение выдано$/);
  for (const value of ["2020-01-01T00:00", "2040-01-01T00:00"]) {
    time(value);
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
    expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
  }
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).permissions[0]).toEqual({
    id: "p1",
    subject: { type: "user", id: "one" },
    serviceId: "service",
  });
});

it("временная группа сохраняет сроки и результат после экспорта, импорта и перезагрузки", async () => {
  const view = load({ ...config, permissions: [] });
  pick();
  fireEvent.change(screen.getByTestId("permission-subject-select"), {
    target: { value: "group:north" },
  });
  fireEvent.change(screen.getByTestId("permission-service-select"), {
    target: { value: "service" },
  });
  fireEvent.change(screen.getByTestId("permission-starts-at"), {
    target: { value: bounds.startsAt },
  });
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: bounds.expiresAt },
  });
  fireEvent.click(screen.getByTestId("permission-add"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Разрешение выдано$/);
  time("2026-03-01T09:30");
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Северная");
  const href = screen.getByTestId("export-link").getAttribute("href")!;
  const exported = decodeURIComponent(href.slice(href.indexOf(",") + 1));
  expect(JSON.parse(exported).permissions).toEqual([
    { id: "p1", subject: { type: "group", id: "north" }, serviceId: "service", ...bounds },
  ]);
  fireEvent.click(screen.getByTestId("permission-remove-p1"));
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
  await userEvent
    .setup()
    .upload(
      screen.getByTestId("import-input"),
      new File([exported], "temporary.json", { type: "application/json" }),
    );
  await userEvent.setup().click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent(/^Конфигурация заменена$/);
  expect(screen.getByTestId("access-sources")).toHaveTextContent("Северная");
  view.unmount();
  renderApp();
  pick();
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent(bounds.startsAt);
  expect(screen.getByTestId("permission-item-p1")).toHaveTextContent(bounds.expiresAt);
  for (const [value, granted] of [
    ["2026-03-01T09:30", true],
    ["2026-03-01T08:59", false],
    ["2026-03-01T10:01", false],
  ] as const) {
    time(value);
    expect(screen.getByTestId("access-result")).toHaveTextContent(
      granted ? /^Доступ есть$/ : /^Доступа нет$/,
    );
  }
});

it("ошибка пропущенного локального времени скрывает ответ и не меняет конфигурацию", () => {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone !== "America/Los_Angeles") return;
  load();
  pick();
  time("2026-03-01T09:30");
  const saved = localStorage.getItem(STORAGE_KEY);
  time("2026-03-08T02:30");
  expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-08T02:30");
  expect(screen.getByTestId("evaluation-error")).toBeInTheDocument();
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  fireEvent.change(screen.getByTestId("permission-subject-select"), {
    target: { value: "group:north" },
  });
  fireEvent.change(screen.getByTestId("permission-service-select"), {
    target: { value: "service" },
  });
  fireEvent.change(screen.getByTestId("permission-starts-at"), {
    target: { value: "2026-03-08T02:30" },
  });
  fireEvent.click(screen.getByTestId("permission-add"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/startsAt/);
  expect(screen.getByTestId("permission-starts-at")).toHaveValue("2026-03-08T02:30");
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
});

it("сохраняет p6 и исходный срок после явного отзыва, проверяет прошлое и минуту отзыва", () => {
  const original = {
    ...config.permissions[0],
    id: "p6",
    startsAt: "2026-03-01T09:00",
    expiresAt: "2026-03-15T18:00",
  };
  load({ ...config, permissions: [original] });
  pick();
  const input = screen.getByTestId("permission-revoked-at");
  expect(input).toHaveAttribute("type", "datetime-local");
  expect(input).toHaveAttribute("step", "60");
  fireEvent.change(input, { target: { value: "2026-03-06T09:00" } });
  fireEvent.click(screen.getByTestId("permission-revoke-p6"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Разрешение отозвано$/);
  const row = screen.getByTestId("permission-item-p6");
  expect(row).toHaveTextContent(original.startsAt);
  expect(row).toHaveTextContent(original.expiresAt);
  expect(row).toHaveTextContent("Отозвано с 2026-03-06T09:00");
  expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
    version: 1,
    ...config,
    permissions: [{ ...original, revokedAt: "2026-03-06T09:00" }],
  });
  for (const [minute, granted] of [
    ["08:59", true],
    ["09:00", false],
    ["09:01", false],
  ] as const) {
    time(`2026-03-06T${minute}`);
    expect(screen.getByTestId("access-result")).toHaveTextContent(
      granted ? /^Доступ есть$/ : /^Доступа нет$/,
    );
    expect(!!screen.queryByTestId("access-sources")).toBe(granted);
  }
  expect(screen.getByTestId("access-explanation")).toHaveTextContent("отозвано");
  expect(screen.getByTestId("access-explanation")).toHaveTextContent("2026-03-06T09:00");
});

it.each(["permanent", "temporary", "revoked"])(
  "отдельно удаляет %s запись, сохраняя независимую группу",
  (kind) => {
    const direct = {
      ...config.permissions[0],
      id: "p6",
      ...(kind === "permanent" ? { startsAt: undefined, expiresAt: undefined } : {}),
    };
    const group = {
      id: "group",
      subject: { type: "group" as const, id: "north" },
      serviceId: "service",
    };
    load({ ...config, permissions: [direct, group] });
    pick();
    time("2026-03-01T09:30");
    if (kind === "revoked") {
      fireEvent.change(screen.getByTestId("permission-revoked-at"), {
        target: { value: "2026-03-01T09:30" },
      });
      fireEvent.click(screen.getByTestId("permission-revoke-p6"));
    }
    expect(screen.getByTestId("permission-item-p6")).toBeInTheDocument();
    const remove = screen.getByTestId("permission-remove-p6");
    expect(remove).toHaveTextContent(/^Удалить$/);
    fireEvent.click(remove);
    expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
    expect(
      within(screen.getByTestId("access-sources"))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Группа «Северная»"]);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      version: 1,
      ...config,
      permissions: [group],
    });
    time("2026-03-01T09:00");
    expect(screen.getByTestId("access-sources")).not.toHaveTextContent("Прямое разрешение");
  },
);

it.each(["startsAt", "expiresAt"] as const)(
  "пустое поле отзыва берёт изменённый evaluation-time для %s, а не часы",
  (field) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2040-01-01T12:00"));
    const original = {
      id: "p6",
      subject: { type: "user" as const, id: "one" },
      serviceId: "service",
      [field]: field === "startsAt" ? "2026-03-01T09:00" : "2026-03-15T18:00",
    };
    const permanent = {
      id: "permanent",
      subject: { type: "user" as const, id: "one" },
      serviceId: "service",
    };
    const view = load({ ...config, permissions: [original, permanent] });
    try {
      expect(screen.queryByTestId("permission-revoke-permanent")).not.toBeInTheDocument();
      time("2026-03-06T09:00");
      time("2026-03-07T12:00");
      expect(screen.getByTestId("permission-revoked-at")).toHaveValue("");
      fireEvent.click(screen.getByTestId("permission-revoke-p6"));
      expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Разрешение отозвано$/);
      expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(
        "Отозвано с 2026-03-07T12:00",
      );
      expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).permissions).toEqual([
        { ...original, revokedAt: "2026-03-07T12:00" },
        permanent,
      ]);
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  },
);

it("будущий явный отзыв сразу убирает кнопку и оставляет общее поле", () => {
  load();
  time("2026-03-01T09:00");
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2099-03-01T09:00" },
  });
  fireEvent.click(screen.getByTestId("permission-revoke-temporary"));
  expect(screen.queryByTestId("permission-revoke-temporary")).not.toBeInTheDocument();
  expect(screen.getByTestId("permission-revoked-at")).toHaveValue("2099-03-01T09:00");
  expect(screen.getByTestId("permission-item-temporary")).toHaveTextContent(
    "Отозвано с 2099-03-01T09:00",
  );
});

it.each(["direct-group", "two-direct", "group"])(
  "отзыв сохраняет точный список независимых источников: %s",
  (variant) => {
    const selected = {
      ...config.permissions[0],
      id: "p6",
      subject:
        variant === "group"
          ? { type: "group" as const, id: "north" }
          : config.permissions[0].subject,
    };
    const neighbor =
      variant === "two-direct"
        ? { ...config.permissions[0], id: "neighbor", expiresAt: "2026-03-01T11:00" }
        : {
            id: "neighbor",
            subject: { type: "group" as const, id: "north" },
            serviceId: "service",
          };
    const permissions = variant === "group" ? [selected] : [selected, neighbor];
    load({ ...config, permissions });
    pick();
    time("2026-03-01T09:29");
    const names = () =>
      screen.queryByTestId("access-sources")
        ? within(screen.getByTestId("access-sources"))
            .getAllByRole("listitem")
            .map((item) => item.textContent)
        : [];
    const beforeNames =
      variant === "group"
        ? ["Группа «Северная»"]
        : variant === "two-direct"
          ? ["Прямое разрешение", "Прямое разрешение"]
          : ["Прямое разрешение", "Группа «Северная»"];
    expect(names()).toEqual(beforeNames);
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
    fireEvent.change(screen.getByTestId("permission-revoked-at"), {
      target: { value: "2026-03-01T09:30" },
    });
    fireEvent.click(screen.getByTestId("permission-revoke-p6"));
    expect(names()).toEqual(beforeNames);
    expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "active");
    for (const moment of ["2026-03-01T09:30", "2026-03-01T09:31"]) {
      time(moment);
      expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
      expect(
        screen
          .queryAllByTestId("explanation-item-neighbor")
          .map((row) => row.getAttribute("data-status")),
      ).toEqual(variant === "group" ? [] : ["active"]);
      const activeRows = screen
        .getAllByTestId(/^explanation-item-/)
        .filter((row) => row.getAttribute("data-status") === "active");
      expect(activeRows).toHaveLength(names().length);
      expect(names()).toEqual(
        variant === "group"
          ? []
          : variant === "two-direct"
            ? ["Прямое разрешение"]
            : ["Группа «Северная»"],
      );
      expect(screen.getByTestId("access-result")).toHaveTextContent(
        variant === "group" ? /^Доступа нет$/ : /^Доступ есть$/,
      );
    }
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      version: 1,
      ...config,
      permissions: [{ ...selected, revokedAt: "2026-03-01T09:30" }, ...permissions.slice(1)],
    });
  },
);

it("объясняет неверный момент отзыва, не сохраняет ошибку и принимает явный при пустом evaluation-time", () => {
  load();
  const before = localStorage.getItem(STORAGE_KEY);
  const exported = screen.getByTestId("export-link").getAttribute("href");
  time("");
  fireEvent.click(screen.getByTestId("permission-revoke-temporary"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/revokedAt/);
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2026-03-01T09:30:01" },
  });
  fireEvent.click(screen.getByTestId("permission-revoke-temporary"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/revokedAt/);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
  expect(screen.getByTestId("export-link")).toHaveAttribute("href", exported);
  expect(screen.getByTestId("permission-item-temporary")).not.toHaveTextContent("Отозвано с");
  expect(screen.getByTestId("permission-revoke-temporary")).toBeInTheDocument();
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2026-03-01T09:30" },
  });
  fireEvent.click(screen.getByTestId("permission-revoke-temporary"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Разрешение отозвано$/);
  expect(screen.getByTestId("permission-item-temporary")).toHaveTextContent(
    "Отозвано с 2026-03-01T09:30",
  );
});

it("панель сохраняет отзыв при редактировании и объясняет запрет постоянного срока", () => {
  load();
  pick();
  time("2026-03-01T09:29");
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2026-03-01T09:30" },
  });
  fireEvent.click(screen.getByTestId("permission-revoke-temporary"));
  fireEvent.click(screen.getByTestId("permission-edit-temporary"));
  fireEvent.change(screen.getByTestId("permission-expires-at"), {
    target: { value: "2026-03-02T10:00" },
  });
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2026-03-01T09:45" },
  });
  fireEvent.click(screen.getByTestId("permission-save"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/^Срок сохранён$/);
  expect(screen.getByTestId("permission-item-temporary")).toHaveTextContent(
    "Отозвано с 2026-03-01T09:30",
  );
  expect(screen.getByTestId("permission-item-temporary")).toHaveTextContent("2026-03-02T10:00");
  time("2026-03-01T09:30");
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
  const saved = localStorage.getItem(STORAGE_KEY);
  fireEvent.change(screen.getByTestId("permission-starts-at"), { target: { value: "" } });
  fireEvent.change(screen.getByTestId("permission-expires-at"), { target: { value: "" } });
  fireEvent.click(screen.getByTestId("permission-save"));
  expect(screen.getByTestId("permission-message")).toHaveTextContent(/отозванное.*постоянным/);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  expect(JSON.parse(saved!).permissions[0]).toEqual({
    ...config.permissions[0],
    expiresAt: "2026-03-02T10:00",
    revokedAt: "2026-03-01T09:30",
  });
});

it.each(["minute", "focus", "visibility"])(
  "список учитывает отзыв по часам через %s, выбранное прошлое остаётся прежним",
  (trigger) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T09:29:42"));
    const view = load();
    try {
      pick();
      time("2026-03-01T09:15");
      fireEvent.change(screen.getByTestId("permission-revoked-at"), {
        target: { value: "2026-03-01T09:30" },
      });
      fireEvent.click(screen.getByTestId("permission-revoke-temporary"));
      const row = screen.getByTestId("permission-item-temporary");
      expect(row).toHaveTextContent("действует");
      expect(row).toHaveTextContent("Отозвано с 2026-03-01T09:30");
      act(() => {
        if (trigger === "minute") vi.advanceTimersByTime(18000);
        else {
          vi.setSystemTime(new Date("2026-03-01T09:30:10"));
          if (trigger === "focus") window.dispatchEvent(new Event("focus"));
          else document.dispatchEvent(new Event("visibilitychange"));
        }
      });
      expect(row).toHaveTextContent("отозвано");
      expect(row).not.toHaveTextContent("действует");
      expect(screen.getByTestId("evaluation-time")).toHaveValue("2026-03-01T09:15");
      expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  },
);

it("одна ошибка revokedAt отклоняет импорт целиком, сохраняя текущую и сохранённую конфигурации", async () => {
  load();
  pick();
  time("2026-03-01T09:15");
  const saved = localStorage.getItem(STORAGE_KEY);
  const exported = screen.getByTestId("export-link").getAttribute("href");
  const file = {
    version: 1,
    ...config,
    permissions: [
      { ...config.permissions[0], id: "valid", revokedAt: "2026-03-01T09:30" },
      { ...config.permissions[0], id: "invalid", revokedAt: "2026-02-30T09:00" },
      { ...config.permissions[0], id: "another" },
    ],
  };
  await userEvent
    .setup()
    .upload(
      screen.getByTestId("import-input"),
      new File([JSON.stringify(file)], "invalid.json", { type: "application/json" }),
    );
  expect(await screen.findByTestId("import-error")).toHaveTextContent(
    /permissions\[1\].*revokedAt/,
  );
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(1);
  expect(screen.getByTestId("permission-item-temporary")).not.toHaveTextContent("Отозвано с");
  expect(screen.getByTestId("permission-revoke-temporary")).toBeInTheDocument();
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  expect(screen.getByTestId("export-link")).toHaveAttribute("href", exported);
});

it("отозванная запись переживает экспорт, импорт и перезагрузку с прежними источниками", async () => {
  const original = { ...config.permissions[0], id: "p6" };
  const group = {
    ...config.permissions[0],
    id: "group",
    subject: { type: "group" as const, id: "north" },
  };
  const first = load({ ...config, permissions: [original, group] });
  pick();
  fireEvent.change(screen.getByTestId("permission-revoked-at"), {
    target: { value: "2026-03-01T09:30" },
  });
  fireEvent.click(screen.getByTestId("permission-revoke-p6"));
  const verify = () => {
    const row = screen.getByTestId("permission-item-p6");
    expect(row).toHaveTextContent(bounds.startsAt);
    expect(row).toHaveTextContent(bounds.expiresAt);
    expect(row).toHaveTextContent("Отозвано с 2026-03-01T09:30");
    expect(screen.queryByTestId("permission-revoke-p6")).not.toBeInTheDocument();
    for (const [moment, expected] of [
      ["2026-03-01T09:29", ["Прямое разрешение", "Группа «Северная»"]],
      ["2026-03-01T09:30", ["Группа «Северная»"]],
      ["2026-03-01T09:31", ["Группа «Северная»"]],
    ] as const) {
      time(moment);
      expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
      expect(
        within(screen.getByTestId("access-sources"))
          .getAllByRole("listitem")
          .map((item) => item.textContent),
      ).toEqual(expected);
    }
  };
  verify();
  const href = screen.getByTestId("export-link").getAttribute("href")!;
  const exported = decodeURIComponent(href.slice(href.indexOf(",") + 1));
  const expectedConfig = {
    version: 1,
    ...config,
    permissions: [{ ...original, revokedAt: "2026-03-01T09:30" }, group],
  };
  expect(JSON.parse(exported)).toEqual(expectedConfig);
  fireEvent.click(screen.getByTestId("permission-remove-p6"));
  expect(screen.queryByTestId("permission-item-p6")).not.toBeInTheDocument();
  await userEvent
    .setup()
    .upload(
      screen.getByTestId("import-input"),
      new File([exported], "revoked.json", { type: "application/json" }),
    );
  await userEvent.setup().click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent(/^Конфигурация заменена$/);
  verify();
  first.unmount();
  renderApp();
  pick();
  verify();
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual(expectedConfig);
});

it("импорт экспорта, сделанного до отзыва, сохраняет отзыв и возвращает другие правки", async () => {
  const revokedAt = "2026-03-01T09:30";
  const first = load({
    ...config,
    services: [
      { id: "service", name: "Репозиторий" },
      { id: "mail", name: "Почта" },
    ],
    permissions: [
      { ...config.permissions[0], id: "p6" },
      { id: "mail", subject: { type: "user", id: "one" }, serviceId: "mail" },
    ],
  });
  pick();
  time(revokedAt);
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
  const href = screen.getByTestId("export-link").getAttribute("href")!;
  const exported = decodeURIComponent(href.slice(href.indexOf(",") + 1));
  fireEvent.click(screen.getByTestId("permission-revoke-p6"));
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
  fireEvent.click(screen.getByTestId("permission-remove-mail"));
  expect(screen.queryByTestId("permission-item-mail")).not.toBeInTheDocument();

  await userEvent
    .setup()
    .upload(
      screen.getByTestId("import-input"),
      new File([exported], "before-revoke.json", { type: "application/json" }),
    );
  const preview = await screen.findByTestId("import-preview");
  expect(within(preview).getByTestId("import-preview-kept-p6")).toHaveTextContent(revokedAt);
  expect(within(preview).queryAllByTestId(/^import-preview-(added|removed|changed)-p6$/)).toEqual(
    [],
  );
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  await userEvent.setup().click(within(preview).getByTestId("import-confirm"));
  await screen.findByTestId("import-status");
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
  expect(screen.getByTestId("permission-item-mail")).toBeInTheDocument();
  expect(screen.getByTestId("explanation-item-p6")).toHaveAttribute("data-status", "revoked");
  expect(screen.getByTestId("permission-item-p6")).toHaveTextContent(`Отозвано с ${revokedAt}`);
  expect(screen.getByTestId("import-status")).toHaveTextContent("Сохранены ранее заданные отзывы");
  time("2026-03-01T09:31");
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();

  const afterHref = screen.getByTestId("export-link").getAttribute("href")!;
  const afterExport = decodeURIComponent(afterHref.slice(afterHref.indexOf(",") + 1));
  const saved = localStorage.getItem(STORAGE_KEY);
  expect(saved).toBe(afterExport);
  expect(JSON.parse(afterExport).permissions).toContainEqual(
    expect.objectContaining({ id: "p6", revokedAt }),
  );

  first.unmount();
  renderApp();
  pick();
  time("2026-03-01T09:29");
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
  time(revokedAt);
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
  expect(screen.getByTestId("permission-item-mail")).toBeInTheDocument();
});

it.each([
  {
    incomingRevocation: "2026-03-01T09:15",
    kind: "changed",
    revocationText: "Момент отзыва меняется с «2026-03-01T09:30» на «2026-03-01T09:15»",
    appliedRevocation: "2026-03-01T09:15",
  },
  {
    incomingRevocation: "2026-03-01T09:45",
    kind: "kept",
    revocationText: "Сохранится отзыв разрешения «temporary» с 2026-03-01T09:30",
    appliedRevocation: "2026-03-01T09:30",
  },
])(
  "показывает строку $kind с отзывом и изменением срока перед применением файла",
  async ({ incomingRevocation, kind, revocationText, appliedRevocation }) => {
    const [original] = config.permissions;
    load({ ...config, permissions: [{ ...original, revokedAt: "2026-03-01T09:30" }] });
    const incoming = { ...original, expiresAt: "2026-03-01T11:00", revokedAt: incomingRevocation };
    await uploadConfig({ ...config, permissions: [incoming] });

    const preview = await screen.findByTestId("import-preview");
    const row = within(preview).getByTestId(`import-preview-${kind}-temporary`);
    expect(within(preview).getAllByTestId(/^import-preview-(added|removed|changed|kept)-/)).toEqual(
      [row],
    );
    expect(row).toHaveTextContent(revocationText);
    expect(row).toHaveTextContent(
      "Окончание срока меняется с «2026-03-01T10:00» на «2026-03-01T11:00»",
    );

    await userEvent.setup().click(within(preview).getByTestId("import-confirm"));
    expect(screen.getByTestId("import-status")).toBeVisible();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).permissions).toEqual([
      { ...incoming, revokedAt: appliedRevocation },
    ]);
  },
);

it("показывает сохранённый отзыв в уже открытом предпросмотре и применяет его", async () => {
  load();
  await uploadConfig(config);
  const preview = await screen.findByTestId("import-preview");
  expect(within(preview).getByTestId("import-preview-empty")).toBeVisible();

  const revokedAt = "2026-03-01T09:30";
  time(revokedAt);
  const events = userEvent.setup();
  await events.click(screen.getByTestId("permission-revoke-temporary"));

  expect(within(preview).queryByTestId("import-preview-empty")).not.toBeInTheDocument();
  expect(within(preview).getByTestId("import-preview-kept-temporary")).toHaveTextContent(
    `Сохранится отзыв разрешения «temporary» с ${revokedAt}`,
  );
  await events.click(within(preview).getByTestId("import-confirm"));
  expect(screen.getByTestId("import-status")).toHaveTextContent("Сохранены ранее заданные отзывы");
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!).permissions).toEqual([
    { ...config.permissions[0], revokedAt },
  ]);
});

it("показывает ошибку импорта постоянной записи, совпадающей с отозванной", async () => {
  const { id, subject, serviceId } = config.permissions[0];
  const current = {
    ...config,
    permissions: [{ ...config.permissions[0], revokedAt: "2026-03-01T09:30" }],
  };
  load(current);
  const before = localStorage.getItem(STORAGE_KEY);
  const exported = screen.getByTestId("export-link").getAttribute("href");
  await uploadConfig({ ...config, permissions: [{ id, subject, serviceId }] });

  expect(await screen.findByTestId("import-error")).toHaveTextContent(
    "отозванное разрешение «temporary» нельзя сделать постоянным (revokedAt)",
  );
  expect(screen.queryByTestId("import-preview")).not.toBeInTheDocument();
  expect(screen.queryByTestId("import-status")).not.toBeInTheDocument();
  expect(screen.getByTestId("export-link")).toHaveAttribute("href", exported);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(before);
});

it("импорт временного файла без revokedAt сохраняет включённые границы без подстановки отзыва", async () => {
  load({ ...config, permissions: [] });
  pick();
  await userEvent
    .setup()
    .upload(
      screen.getByTestId("import-input"),
      new File([exportConfig(config)], "temporary-old.json", { type: "application/json" }),
    );
  await userEvent.setup().click(await screen.findByTestId("import-confirm"));
  expect(await screen.findByTestId("import-status")).toHaveTextContent(/^Конфигурация заменена$/);
  expect(screen.getByTestId("permission-revoke-temporary")).toBeInTheDocument();
  expect(screen.getByTestId("permission-item-temporary")).not.toHaveTextContent("Отозвано с");
  for (const [minute, granted] of [
    ["08:59", false],
    ["09:00", true],
    ["10:00", true],
    ["10:01", false],
  ] as const) {
    time(`2026-03-01T${minute}`);
    expect(screen.getByTestId("access-result")).toHaveTextContent(
      granted ? /^Доступ есть$/ : /^Доступа нет$/,
    );
    expect(!!screen.queryByTestId("access-sources")).toBe(granted);
  }
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ version: 1, ...config });
});

it("меняет статус и русский текст строки на границах интервала без отзыва", () => {
  load({ ...config, permissions: [{ ...config.permissions[0], id: "p6" }] });
  pick();
  for (const [minute, status, text, granted] of [
    ["08:59", "pending", "ещё не началось", false],
    ["09:00", "active", "действует", true],
    ["10:00", "active", "действует", true],
    ["10:01", "expired", "истекло", false],
  ] as const) {
    time(`2026-03-01T${minute}`);
    const explanation = screen.getByTestId("access-explanation");
    expect(within(explanation).getAllByTestId(/^explanation-item-/)).toHaveLength(1);
    const row = within(explanation).getByTestId("explanation-item-p6");
    expect(row).toHaveAttribute("data-status", status);
    expect(row).toHaveTextContent(text);
    expect(screen.getByTestId("access-result")).toHaveTextContent(
      granted ? /^Доступ есть$/ : /^Доступа нет$/,
    );
    const sources = screen.queryByTestId("access-sources");
    expect(!!sources).toBe(granted);
    expect(
      sources
        ? within(sources)
            .getAllByRole("listitem")
            .map((item) => item.textContent)
        : [],
    ).toEqual(granted ? ["Прямое разрешение"] : []);
  }
});

it("синхронно объясняет границы и отзыв прямого и группового источников", () => {
  const selected = { ...config.permissions[0], revokedAt: "2026-03-01T09:30" };
  const group = { ...selected, id: "group", subject: { type: "group" as const, id: "north" } };
  load({ ...config, permissions: [selected, group] });
  fireEvent.change(screen.getByLabelText("Группа"), { target: { value: "other" } });
  pick();
  for (const [minute, status, count] of [
    ["08:59", "pending", 0],
    ["09:00", "active", 2],
    ["09:29", "active", 2],
    ["09:30", "revoked", 0],
    ["10:01", "revoked", 0],
  ] as const) {
    time("2026-03-01T" + minute);
    const rows = within(screen.getByTestId("access-explanation")).getAllByTestId(
      /^explanation-item-/,
    );
    expect(rows.map((row) => row.getAttribute("data-status"))).toEqual([status, status]);
    expect(rows.filter((row) => row.getAttribute("data-status") === "active")).toHaveLength(count);
    expect(
      screen.queryByTestId("access-sources")
        ? within(screen.getByTestId("access-sources")).getAllByRole("listitem").length
        : 0,
    ).toBe(count);
    expect(screen.getByTestId("access-result")).toHaveTextContent(
      count ? /^Доступ есть$/ : /^Доступа нет$/,
    );
    expect(screen.getByLabelText("Группа")).toHaveValue("other");
    expect(screen.getByTestId("user-select")).toHaveValue("one");
    expect(screen.getByTestId("service-select")).toHaveValue("service");
  }
});

it("показывает заданные даты действующей записи и будущий отзыв без выдуманных границ", () => {
  load({
    ...config,
    permissions: [
      { ...config.permissions[0], revokedAt: "2026-03-01T09:45" },
      {
        id: "end-only",
        subject: { type: "group", id: "north" },
        serviceId: "service",
        expiresAt: "2026-03-01T10:00",
      },
      { id: "permanent", subject: { type: "user", id: "one" }, serviceId: "service" },
    ],
  });
  pick();
  time("2026-03-01T09:30");
  const row = screen.getByTestId("explanation-item-temporary");
  expect(row).toHaveAttribute("data-status", "active");
  expect(row).toHaveTextContent("Начало 2026-03-01T09:00");
  expect(row).toHaveTextContent("Окончание 2026-03-01T10:00");
  expect(row).toHaveTextContent("Отзыв с 2026-03-01T09:45");
  const end = screen.getByTestId("explanation-item-end-only");
  expect(end).toHaveTextContent("Окончание 2026-03-01T10:00");
  expect(end).not.toHaveTextContent(/Начало|Отзыв с/);
  expect(screen.getByTestId("explanation-item-permanent")).not.toHaveTextContent(
    /Начало|Окончание|Отзыв с|\d{4}-\d{2}-\d{2}/,
  );
  time("");
  expect(screen.getByTestId("access-explanation")).toHaveTextContent(
    "Укажите существующие локальные дату и время до минуты",
  );
  expect(screen.queryAllByTestId(/^explanation-item-/)).toHaveLength(0);
  expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
});
