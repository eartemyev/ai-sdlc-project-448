import { describe, expect, it } from "vitest";
import { calculateAccess, explainAccess } from "./access";
import type { Config } from "./model";

const config: Config = {
  users: [
    { id: "anna", name: "Анна Белова", groupIds: ["accounting", "support"] },
    { id: "boris", name: "Борис Каримов", groupIds: ["support"] },
    { id: "vera", name: "Вера Лисицына", groupIds: [] },
  ],
  groups: [
    { id: "accounting", name: "Бухгалтерия" },
    { id: "support", name: "Поддержка" },
  ],
  services: [
    { id: "ledger", name: "Учёт" },
    { id: "mail", name: "Почта" },
  ],
  permissions: [
    { id: "p1", subject: { type: "user", id: "boris" }, serviceId: "ledger" },
    { id: "p2", subject: { type: "group", id: "accounting" }, serviceId: "ledger" },
    { id: "p3", subject: { type: "group", id: "support" }, serviceId: "mail" },
    { id: "p4", subject: { type: "user", id: "anna" }, serviceId: "mail" },
  ],
};

const at = new Date("2026-10-06T12:00:00Z");

describe("calculateAccess", () => {
  it("даёт доступ по прямому разрешению", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "ledger", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "direct", permissionId: "p1" }]);
  });

  it("даёт доступ по разрешению группы", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([{ kind: "group", permissionId: "p3", groupId: "support" }]);
  });

  it("называет прямой и групповой источники вместе", () => {
    const result = calculateAccess(config, { userId: "anna", serviceId: "mail", at });

    expect(result.granted).toBe(true);
    expect(result.sources).toEqual([
      { kind: "direct", permissionId: "p4" },
      { kind: "group", permissionId: "p3", groupId: "support" },
    ]);
  });

  it("называет все действующие источники нескольких групп на один сервис", () => {
    const multipleGroups: Config = {
      ...config,
      permissions: [
        config.permissions[1],
        {
          ...config.permissions[2],
          serviceId: "ledger",
          startsAt: "2026-03-01T09:00",
          expiresAt: "2026-03-01T10:00",
        },
      ],
    };
    expect(
      calculateAccess(multipleGroups, {
        userId: "anna",
        serviceId: "ledger",
        at: new Date("2026-03-01T09:30"),
      }),
    ).toEqual({
      granted: true,
      sources: [
        { kind: "group", permissionId: "p2", groupId: "accounting" },
        { kind: "group", permissionId: "p3", groupId: "support" },
      ],
    });
  });

  it("не даёт доступ без разрешений", () => {
    const result = calculateAccess(config, { userId: "vera", serviceId: "ledger", at });

    expect(result).toEqual({ granted: false, sources: [] });
  });

  it("не берёт разрешения чужих групп и других сервисов", () => {
    const result = calculateAccess(config, { userId: "boris", serviceId: "unknown", at });

    expect(result.granted).toBe(false);
  });

  it("принимает момент расчёта параметром и даёт тот же ответ в любое время", () => {
    const early = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2020-01-01T00:00:00Z"),
    });
    const late = calculateAccess(config, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2040-01-01T00:00:00Z"),
    });

    expect(early).toEqual(late);
  });
});

describe("включённые локальные границы", () => {
  it.each([
    ["08:59", false],
    ["09:00", true],
    ["09:30", true],
    ["10:00", true],
    ["10:01", false],
  ])("интервал 09:00–10:00 в %s: %s", (time, granted) => {
    const timed: Config = {
      ...config,
      permissions: [
        { ...config.permissions[0], startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T10:00" },
      ],
    };
    expect(
      calculateAccess(timed, {
        userId: "boris",
        serviceId: "ledger",
        at: new Date(`2026-03-01T${time}:59`),
      }).granted,
    ).toBe(granted);
  });
});

it.each([
  [{ startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T09:00" }, "2026-03-01T08:59:00", false],
  [{ startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T09:00" }, "2026-03-01T09:00:00", true],
  [{ startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T09:00" }, "2026-03-01T09:00:59", true],
  [{ startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T09:00" }, "2026-03-01T09:01:00", false],
  [{ startsAt: "2026-03-01T09:00" }, "2026-03-01T08:59:59", false],
  [{ startsAt: "2026-03-01T09:00" }, "2026-03-01T09:00:00", true],
  [{ startsAt: "2026-03-01T09:00" }, "2040-01-01T00:00:00", true],
  [{ expiresAt: "2026-03-01T10:00" }, "2020-01-01T00:00:00", true],
  [{ expiresAt: "2026-03-01T10:00" }, "2026-03-01T10:00:00", true],
  [{ expiresAt: "2026-03-01T10:00" }, "2026-03-01T10:01:00", false],
  [{ startsAt: "2026-03-01T23:59", expiresAt: "2026-03-02T00:00" }, "2026-03-02T00:00:59", true],
  [{ startsAt: "2026-03-01T23:59", expiresAt: "2026-03-02T00:00" }, "2026-03-02T00:01:00", false],
  [{}, "2040-01-01T00:00:00", true],
])("оценивает %j в %s", (bounds, time, granted) => {
  const timed: Config = { ...config, permissions: [{ ...config.permissions[0], ...bounds }] };
  expect(
    calculateAccess(timed, { userId: "boris", serviceId: "ledger", at: new Date(time) }).granted,
  ).toBe(granted);
});

it("объясняет недействующие источники, сохраняя порядок и независимый доступ", () => {
  const timed: Config = {
    ...config,
    permissions: [
      {
        id: "g-expired",
        subject: { type: "group", id: "support" },
        serviceId: "mail",
        expiresAt: "2026-03-01T09:00",
      },
      {
        id: "g-active",
        subject: { type: "group", id: "support" },
        serviceId: "mail",
        startsAt: "2026-03-01T09:00",
        expiresAt: "2026-03-01T10:00",
      },
      {
        id: "u-future",
        subject: { type: "user", id: "anna" },
        serviceId: "mail",
        startsAt: "2026-03-01T10:00",
      },
      { id: "u-active", subject: { type: "user", id: "anna" }, serviceId: "mail" },
      {
        id: "u-expired",
        subject: { type: "user", id: "anna" },
        serviceId: "mail",
        expiresAt: "2026-03-01T09:00",
      },
      {
        id: "foreign",
        subject: { type: "user", id: "boris" },
        serviceId: "mail",
        expiresAt: "2026-03-01T09:00",
      },
      {
        id: "foreign-group",
        subject: { type: "group", id: "unknown" },
        serviceId: "mail",
        expiresAt: "2026-03-01T09:00",
      },
      {
        id: "foreign-service",
        subject: { type: "user", id: "anna" },
        serviceId: "ledger",
        expiresAt: "2026-03-01T09:00",
      },
    ],
  };
  const before = structuredClone(timed);
  const query = { userId: "anna", serviceId: "mail", at: new Date("2026-03-01T09:30:59") };
  const result = calculateAccess(timed, query);
  expect(result).toEqual({
    granted: true,
    sources: [
      { kind: "direct", permissionId: "u-active" },
      { kind: "group", permissionId: "g-active", groupId: "support" },
    ],
    inactiveSources: [
      {
        kind: "direct",
        permissionId: "u-future",
        startsAt: "2026-03-01T10:00",
        reason: "not-started",
      },
      {
        kind: "direct",
        permissionId: "u-expired",
        expiresAt: "2026-03-01T09:00",
        reason: "expired",
      },
      {
        kind: "group",
        permissionId: "g-expired",
        groupId: "support",
        expiresAt: "2026-03-01T09:00",
        reason: "expired",
      },
    ],
  });
  expect(calculateAccess(timed, query)).toEqual(result);
  expect(timed).toEqual(before);
  expect(query.at.getSeconds()).toBe(59);
});

it("сохраняет постоянный источник рядом с временным и объясняет полный отказ", () => {
  const permanent = {
    id: "permanent",
    subject: { type: "user" as const, id: "anna" },
    serviceId: "mail",
  };
  const temporary = {
    ...permanent,
    id: "temporary",
    startsAt: "2026-03-01T09:00",
    expiresAt: "2026-03-01T10:00",
  };
  const timed = { ...config, permissions: [permanent, temporary] };
  const query = { userId: "anna", serviceId: "mail", at: new Date("2026-03-01T09:30") };
  expect(calculateAccess(timed, query).sources.map((s) => s.permissionId)).toEqual([
    "permanent",
    "temporary",
  ]);
  query.at = new Date("2026-03-01T10:01");
  expect(calculateAccess(timed, query).sources).toEqual([
    { kind: "direct", permissionId: "permanent" },
  ]);
  const inactive = calculateAccess(
    {
      ...timed,
      permissions: [
        temporary,
        { ...temporary, id: "future", startsAt: "2027-01-01T00:00", expiresAt: undefined },
      ],
    },
    query,
  );
  expect(inactive.granted).toBe(false);
  expect(inactive.sources).toEqual([]);
  expect(inactive.inactiveSources?.map((s) => s.reason)).toEqual(["expired", "not-started"]);
});

it.each(["2026-03-01T08:59", "2026-03-01T09:30", "2026-03-01T10:01"])(
  "оценивает временную группу в %s",
  (time) => {
    const timed: Config = {
      ...config,
      permissions: [
        {
          id: "timed-group",
          subject: { type: "group", id: "support" },
          serviceId: "mail",
          startsAt: "2026-03-01T09:00",
          expiresAt: "2026-03-01T10:00",
        },
      ],
    };
    const result = calculateAccess(timed, {
      userId: "boris",
      serviceId: "mail",
      at: new Date(time),
    });
    expect(result.sources).toEqual(
      time.endsWith("09:30")
        ? [{ kind: "group", permissionId: "timed-group", groupId: "support" }]
        : [],
    );
  },
);

it("оба повторения локальной минуты при переводе часов имеют одинаковый доступ", () => {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone !== "America/Los_Angeles") return;
  const timed: Config = {
    ...config,
    permissions: [
      { ...config.permissions[0], startsAt: "2026-11-01T01:30", expiresAt: "2026-11-01T01:30" },
    ],
  };
  for (const instant of ["2026-11-01T08:30:59Z", "2026-11-01T09:30:59Z"]) {
    expect(
      calculateAccess(timed, { userId: "boris", serviceId: "ledger", at: new Date(instant) })
        .sources,
    ).toEqual([{ kind: "direct", permissionId: "p1" }]);
  }
});

it("сохраняет порядок p2, p1, p4, p3 и отдельные разрешения одной группы", () => {
  const multiplePermissions: Config = {
    ...config,
    permissions: [
      { id: "p4", subject: { type: "group", id: "support" }, serviceId: "mail" },
      { id: "p2", subject: { type: "user", id: "anna" }, serviceId: "mail" },
      {
        id: "p3",
        subject: { type: "group", id: "support" },
        serviceId: "mail",
        startsAt: "2026-03-01T09:00",
        expiresAt: "2026-03-01T10:00",
      },
      {
        id: "p1",
        subject: { type: "user", id: "anna" },
        serviceId: "mail",
        startsAt: "2026-03-01T09:00",
        expiresAt: "2026-03-01T10:00",
      },
    ],
  };
  expect(
    calculateAccess(multiplePermissions, {
      userId: "anna",
      serviceId: "mail",
      at: new Date("2026-03-01T09:30"),
    }),
  ).toEqual({
    granted: true,
    sources: [
      { kind: "direct", permissionId: "p2" },
      { kind: "direct", permissionId: "p1" },
      { kind: "group", permissionId: "p4", groupId: "support" },
      { kind: "group", permissionId: "p3", groupId: "support" },
    ],
  });
});

it.each([
  ["2026-03-01T09:30", "2026-03-01T09:29:59", null],
  ["2026-03-01T09:30", "2026-03-01T09:30:00", "revoked"],
  ["2026-03-01T09:30", "2026-03-01T09:30:59", "revoked"],
  ["2026-03-01T10:00", "2026-03-01T10:00:00", "revoked"],
  ["2026-03-01T08:00", "2026-03-01T07:59:00", "not-started"],
  ["2026-03-01T08:00", "2026-03-01T08:00:00", "revoked"],
  ["2026-03-01T08:00", "2026-03-01T09:00:00", "revoked"],
  ["2026-03-01T11:00", "2026-03-01T10:00:59", null],
  ["2026-03-01T11:00", "2026-03-01T10:01:00", "expired"],
  ["2026-03-01T11:00", "2026-03-01T11:00:00", "revoked"],
  ["2026-03-01T09:30", "2026-03-02T12:00:00", "revoked"],
] as const)(
  "отзыв %s при запросе %s даёт причину %s и не меняет входы",
  (revokedAt, moment, reason) => {
    const permission = {
      id: "p6",
      subject: { type: "user" as const, id: "boris" },
      serviceId: "ledger",
      startsAt: "2026-03-01T09:00",
      expiresAt: "2026-03-01T10:00",
      revokedAt,
    };
    const input = { ...config, permissions: [permission] };
    const query = { userId: "boris", serviceId: "ledger", at: new Date(moment) };
    const before = structuredClone({ input, query });
    const expected =
      reason === null
        ? { granted: true, sources: [{ kind: "direct", permissionId: "p6" }] }
        : {
            granted: false,
            sources: [],
            inactiveSources: [
              {
                kind: "direct",
                permissionId: "p6",
                startsAt: "2026-03-01T09:00",
                expiresAt: "2026-03-01T10:00",
                revokedAt,
                reason,
              },
            ],
          };
    expect(calculateAccess(input, query)).toEqual(expected);
    expect(calculateAccess(input, query)).toEqual(expected);
    expect({ input, query }).toEqual(before);
  },
);

it("полное объяснение сохраняет смешанный порядок и исключает чужие записи", () => {
  const input: Config = {
    ...config,
    permissions: [
      {
        id: "p4",
        subject: { type: "group", id: "support" },
        serviceId: "mail",
        expiresAt: "2026-03-01T09:00",
      },
      {
        id: "p2",
        subject: { type: "user", id: "anna" },
        serviceId: "mail",
        revokedAt: "2026-03-01T09:00",
      },
      { id: "p3", subject: { type: "group", id: "support" }, serviceId: "mail" },
      {
        id: "p1",
        subject: { type: "user", id: "anna" },
        serviceId: "mail",
        startsAt: "2026-03-01T10:00",
      },
      { id: "foreign", subject: { type: "user", id: "boris" }, serviceId: "mail" },
      { id: "foreign-group", subject: { type: "group", id: "unknown" }, serviceId: "mail" },
      { id: "foreign-service", subject: { type: "user", id: "anna" }, serviceId: "ledger" },
    ],
  };
  const before = structuredClone(input);
  const result = explainAccess(input, {
    userId: "anna",
    serviceId: "mail",
    at: new Date("2026-03-01T09:30:59"),
  });
  expect(result.explanation).toEqual([
    { kind: "direct", permissionId: "p2", status: "revoked", revokedAt: "2026-03-01T09:00" },
    { kind: "direct", permissionId: "p1", status: "pending", startsAt: "2026-03-01T10:00" },
    {
      kind: "group",
      permissionId: "p4",
      groupId: "support",
      status: "expired",
      expiresAt: "2026-03-01T09:00",
    },
    { kind: "group", permissionId: "p3", groupId: "support", status: "active" },
  ]);
  expect(input).toEqual(before);
});

it.each([
  ["08:59:59", "pending"],
  ["09:00:00", "active"],
  ["10:00:59", "active"],
  ["10:01:00", "expired"],
] as const)("объясняет локальную минуту %s как %s", (minute, status) => {
  const input = {
    ...config,
    permissions: [
      { ...config.permissions[0], startsAt: "2026-03-01T09:00", expiresAt: "2026-03-01T10:00" },
    ],
  };
  expect(
    explainAccess(input, {
      userId: "boris",
      serviceId: "ledger",
      at: new Date("2026-03-01T" + minute),
    }).explanation[0].status,
  ).toBe(status);
});

it.each(["user", "group"] as const)(
  "объясняет приоритет отзыва источника %s и независимый доступ",
  (type) => {
    for (const [revokedAt, moment, status] of [
      ["08:00", "07:59", "pending"],
      ["08:00", "08:00", "revoked"],
      ["09:30", "09:29", "active"],
      ["09:30", "09:30", "revoked"],
      ["11:00", "10:01", "expired"],
      ["11:00", "11:00", "revoked"],
    ] as const) {
      const input: Config = {
        ...config,
        permissions: [
          {
            id: "selected",
            subject: { type, id: type === "user" ? "anna" : "support" },
            serviceId: "mail",
            startsAt: "2026-03-01T09:00",
            expiresAt: "2026-03-01T10:00",
            revokedAt: "2026-03-01T" + revokedAt,
          },
          { id: "independent", subject: { type: "group", id: "accounting" }, serviceId: "mail" },
        ],
      };
      const result = explainAccess(input, {
        userId: "anna",
        serviceId: "mail",
        at: new Date("2026-03-01T" + moment),
      });
      expect(result.explanation[0].status).toBe(status);
      expect(result.granted).toBe(true);
      expect(result.sources).toEqual(
        result.explanation
          .filter((item) => item.status === "active")
          .map(
            ({
              status: _status,
              startsAt: _start,
              expiresAt: _end,
              revokedAt: _revoke,
              ...source
            }) => source,
          ),
      );
    }
  },
);

it("объясняет пустую пару и бессрочные записи прежнего формата без дат", () => {
  expect(explainAccess(config, { userId: "vera", serviceId: "mail", at }).explanation).toEqual([]);
  for (const year of [2020, 2040]) {
    expect(
      explainAccess(config, { userId: "boris", serviceId: "ledger", at: new Date(year, 0, 1) }),
    ).toEqual({
      granted: true,
      sources: [{ kind: "direct", permissionId: "p1" }],
      explanation: [{ kind: "direct", permissionId: "p1", status: "active" }],
    });
  }
});
