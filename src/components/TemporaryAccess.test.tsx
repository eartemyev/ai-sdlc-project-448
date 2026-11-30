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
    ["2026-03-01T08:59", "ещё не действует"],
    ["2026-03-01T10:01", "срок истёк"],
  ]) {
    time(moment);
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступа нет$/);
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    expect(screen.getByTestId("inactive-access-sources")).toHaveTextContent("Группа «Северная»");
    expect(screen.getByTestId("inactive-access-sources")).toHaveTextContent(reason);
    expect(screen.getByTestId("inactive-access-sources")).toHaveTextContent(bounds.startsAt);
    expect(screen.getByTestId("inactive-access-sources")).toHaveTextContent(bounds.expiresAt);
    expect(screen.getByLabelText("Группа")).toHaveValue("other");
    expect(screen.getByTestId("user-select")).toHaveValue("one");
    expect(screen.getByTestId("service-select")).toHaveValue("service");
  }
});

it("показывает отдельный элемент каждого действующего прямого разрешения", () => {
  const permanent = {
    id: "permanent",
    subject: { type: "user" as const, id: "one" },
    serviceId: "service",
  };
  load({ ...config, permissions: [permanent, config.permissions[0]] });
  pick();
  time("2026-03-01T09:30");
  expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(2);
  time("2026-03-01T10:01");
  expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
  expect(within(screen.getByTestId("access-sources")).getAllByRole("listitem")).toHaveLength(1);
  expect(screen.getByTestId("inactive-access-sources")).toHaveTextContent("срок истёк");
  expect(screen.getByTestId("inactive-access-sources")).toHaveTextContent("Сотрудник");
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
  expect(await screen.findByTestId("import-status")).toHaveTextContent(/^Конфигурация заменена$/);
  for (const value of ["2020-01-01T00:00", "2040-01-01T00:00"]) {
    time(value);
    expect(screen.getByTestId("access-result")).toHaveTextContent(/^Доступ есть$/);
    const sources = screen.getByTestId("access-sources");
    expect(within(sources).getAllByRole("listitem")).toHaveLength(2);
    expect(sources).toHaveTextContent("Прямое разрешение");
    expect(sources).toHaveTextContent("Группа «Северная»");
  }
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
