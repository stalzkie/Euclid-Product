import { describe, expect, it } from "vitest";
import {
  DEMO_BOARD_IDS,
  isDemoBoard,
  originAllowed,
  type PublicBoard,
} from "@/server/public-board";
import { DEFAULT_DESIGN, mergeDesign, resolveTheme } from "@/lib/design-presets";
import { uuid } from "@/lib/validation";

/**
 * The allow-list is what stops someone else embedding a founder's board on
 * their own site, so the cases that matter are the near misses: a domain that
 * merely *contains* the allowed one, and a subdomain that legitimately should.
 */

function board(allowedDomains: string[], installedAt: string | null = null): PublicBoard {
  return {
    id: "board-1",
    publicId: "brd_test",
    name: "Feature requests",
    workspaceName: "Driftnote",
    appName: "Driftnote",
    appUrl: "https://driftnote.app",
    design: DEFAULT_DESIGN,
    identityMode: "email",
    allowedDomains,
    anonVoteLimit: 10,
    requireApproval: false,
    showBadge: false,
    installedAt,
    categories: ["Feature"],
    isDemo: false,
  };
}

describe("originAllowed", () => {
  it("allows the exact domain", () => {
    expect(originAllowed(board(["driftnote.app"]), "https://driftnote.app")).toBe(true);
  });

  it("allows a subdomain of an allowed domain", () => {
    expect(originAllowed(board(["driftnote.app"]), "https://app.driftnote.app")).toBe(true);
  });

  it("refuses a lookalike domain that merely ends in the same words", () => {
    // The attack: register notdriftnote.app and embed someone else's board.
    expect(originAllowed(board(["driftnote.app"]), "https://notdriftnote.app")).toBe(false);
  });

  it("refuses an unrelated domain", () => {
    expect(originAllowed(board(["driftnote.app"]), "https://evil.example")).toBe(false);
  });

  it("refuses a domain that only contains the allowed one as a prefix", () => {
    expect(originAllowed(board(["driftnote.app"]), "https://driftnote.app.evil.com")).toBe(
      false,
    );
  });

  it("allows loopback while the board has never been served live", () => {
    // "So a founder can test before deploying" — the window this exists for.
    expect(originAllowed(board(["driftnote.app"]), "http://localhost:3000")).toBe(true);
    expect(originAllowed(board(["driftnote.app"]), "http://127.0.0.1:5173")).toBe(true);
    expect(originAllowed(board(["driftnote.app"]), "http://[::1]:8080")).toBe(true);
  });

  it("refuses loopback once the board is live", () => {
    /*
      The bypass this closes: `Origin: http://localhost` used to return true
      before the allow-list was even consulted, so one header opted any caller
      out of it entirely. A board's public id sits in the snippet on the
      founder's own site, so it is not a secret.
    */
    const live = board(["driftnote.app"], "2026-07-31T09:31:54Z");
    expect(originAllowed(live, "http://localhost:3000")).toBe(false);
    expect(originAllowed(live, "http://127.0.0.1:5173")).toBe(false);
  });

  it("still allows loopback on a live board when the founder listed it", () => {
    // Ongoing local development against a live board is opted into, not
    // granted forever to everybody by default.
    const live = board(["driftnote.app", "localhost"], "2026-07-31T09:31:54Z");
    expect(originAllowed(live, "http://localhost:3000")).toBe(true);
  });

  it("still refuses a stranger on a live board", () => {
    const live = board(["driftnote.app"], "2026-07-31T09:31:54Z");
    expect(originAllowed(live, "https://evil.example")).toBe(false);
  });

  it("allows anything when the founder has not locked the board down", () => {
    // Permitted while testing, and flagged in the dashboard.
    expect(originAllowed(board([]), "https://anywhere.example")).toBe(true);
  });

  it("refuses a request with no origin once a list exists", () => {
    expect(originAllowed(board(["driftnote.app"]), null)).toBe(false);
  });

  it("refuses an unparseable origin", () => {
    expect(originAllowed(board(["driftnote.app"]), "not a url")).toBe(false);
  });

  it("ignores case, since hostnames are case insensitive", () => {
    expect(originAllowed(board(["DriftNote.app"]), "https://DRIFTNOTE.APP")).toBe(true);
  });

  it("honours a wildcard entry", () => {
    expect(originAllowed(board(["*.driftnote.app"]), "https://staging.driftnote.app")).toBe(
      true,
    );
  });
});

/**
 * The demo boards are the ones `supabase/seed.sql` writes, and the magic-link
 * endpoint refuses them outright. The property worth pinning is that it keys
 * off the board id and nothing else: the reason this check exists is that
 * `originAllowed` reads a header, and a caller writes its own headers.
 */
describe("isDemoBoard", () => {
  it("recognises every board the seed creates", () => {
    for (const publicId of DEMO_BOARD_IDS) {
      expect(isDemoBoard({ publicId })).toBe(true);
    }
  });

  it("leaves a real customer's board alone", () => {
    expect(isDemoBoard({ publicId: "brd_test" })).toBe(false);
    expect(isDemoBoard(board([]))).toBe(false);
  });

  it("does not match a lookalike id that merely contains a demo one", () => {
    expect(isDemoBoard({ publicId: "brd_8f2k1x_real" })).toBe(false);
    expect(isDemoBoard({ publicId: "xbrd_8f2k1x" })).toBe(false);
  });

  it("believes the column once the migration has been applied", () => {
    // A board that is not in the id list but is flagged in the database. This
    // is the case the hardcoded list cannot answer, and the reason 0033 exists.
    expect(isDemoBoard({ publicId: "brd_someother", isDemo: true })).toBe(true);
  });

  it("still answers before the column exists", () => {
    // `is_demo` missing from the row, which is every read until 0033 lands.
    expect(isDemoBoard({ publicId: DEMO_BOARD_IDS[0] })).toBe(true);
    expect(isDemoBoard({ publicId: "brd_someother" })).toBe(false);
  });

  it("does not let a false column override a seeded id", () => {
    // Belt and braces, in the safe direction: if the two ever disagree, the
    // board is still treated as demo data and still sends no mail.
    expect(isDemoBoard({ publicId: DEMO_BOARD_IDS[0], isDemo: false })).toBe(true);
  });

  it("is not something an allow-list can express, so it ignores domains", () => {
    // A demo board with a configured allow-list is still a demo board: the
    // whole point is that the decision does not come from the request.
    expect(isDemoBoard({ publicId: DEMO_BOARD_IDS[0] })).toBe(true);
    expect(originAllowed(board(["app.euclidhq.com"]), "https://app.euclidhq.com")).toBe(true);
  });
});

describe("mergeDesign", () => {
  it("fills in every default for a board that stored nothing", () => {
    expect(mergeDesign(null)).toEqual(DEFAULT_DESIGN);
    expect(mergeDesign({})).toEqual(DEFAULT_DESIGN);
  });

  it("keeps what the founder set and defaults the rest", () => {
    const merged = mergeDesign({ accent: "#D1347A", heading: "Tell us" });

    expect(merged.accent).toBe("#D1347A");
    expect(merged.heading).toBe("Tell us");
    expect(merged.submitCta).toBe(DEFAULT_DESIGN.submitCta);
  });
});

describe("resolveTheme", () => {
  it("renders a dark board on a dark surface", () => {
    const light = resolveTheme({ ...DEFAULT_DESIGN, theme: "Light" });
    const dark = resolveTheme({ ...DEFAULT_DESIGN, theme: "Dark" });

    expect(light.bg).not.toBe(dark.bg);
    expect(dark.fg).not.toBe(light.fg);
  });

  it("carries the founder's accent through unchanged", () => {
    expect(resolveTheme({ ...DEFAULT_DESIGN, accent: "#7C3AED" }).accent).toBe("#7C3AED");
  });

  it("gives round corners a larger radius than sharp ones", () => {
    const sharp = resolveTheme({ ...DEFAULT_DESIGN, radius: "Sharp" });
    const round = resolveTheme({ ...DEFAULT_DESIGN, radius: "Round" });

    expect(parseInt(round.r16, 10)).toBeGreaterThan(parseInt(sharp.r16, 10));
  });
});

describe("uuid validation", () => {
  const schema = uuid();

  it("accepts a v4 uuid, which is what the database mints", () => {
    expect(schema.safeParse("3f1a9c2e-7b64-4d3a-9f21-2b7c8e5d1a04").success).toBe(true);
  });

  it("accepts a readable fixture id that Postgres also accepts", () => {
    // Stricter-than-the-database validation rejects real rows. This exact
    // shape is what seeded data uses.
    expect(schema.safeParse("55555555-0000-0000-0000-000000000142").success).toBe(true);
  });

  it("accepts upper case", () => {
    expect(schema.safeParse("3F1A9C2E-7B64-4D3A-9F21-2B7C8E5D1A04").success).toBe(true);
  });

  it("refuses anything that is not 8-4-4-4-12 hex", () => {
    for (const bad of ["", "not-a-uuid", "55555555-0000-0000-0000", "zzzzzzzz-0000-0000-0000-000000000142"]) {
      expect(schema.safeParse(bad).success).toBe(false);
    }
  });
});
