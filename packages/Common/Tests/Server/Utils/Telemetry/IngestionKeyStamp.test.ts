import {
  applyIngestionKeyStamp,
  INGESTION_KEY_ATTRIBUTE,
  isReservedIngestionKeyAttribute,
} from "../../../../Server/Utils/Telemetry/IngestionKeyStamp";
import { JSONObject } from "../../../../Types/JSON";
import { describe, expect, test } from "@jest/globals";

/*
 * The stamp is what lets an alarm trust which ingestion key wrote a log row.
 * An ingestion key authenticates its project, not its sender, so every other
 * key of the project can compose any attribute it likes. The control holds
 * only if (1) no spelling a payload can produce survives on a stored row and
 * (2) the one value left is the server's.
 */

const KEY_ID: string = "aaaaaaaa-0000-4000-8000-000000000001";
const FORGED: string = "bbbbbbbb-0000-4000-8000-000000000002";

function row(attributes: JSONObject): JSONObject {
  return {
    attributes: { ...attributes },
    attributeKeys: Object.keys(attributes),
  };
}

describe("isReservedIngestionKeyAttribute", () => {
  test.each([
    INGESTION_KEY_ATTRIBUTE,
    `resource.${INGESTION_KEY_ATTRIBUTE}`,
    `scope.${INGESTION_KEY_ATTRIBUTE}`,
    `anything.nested.${INGESTION_KEY_ATTRIBUTE}`,
    "OneUptime.Ingestion_Key.ID",
    "resource.ONEUPTIME.INGESTION_KEY.ID",
  ])("%s is reserved", (key: string) => {
    expect(isReservedIngestionKeyAttribute(key)).toBe(true);
  });

  test.each([
    "oneuptime.ingestion_key",
    "oneuptime.ingestion_key.id.suffix",
    "myoneuptime.ingestion_key.id",
    "kugelaudio.edge.source",
    "service.name",
  ])("%s is an ordinary attribute", (key: string) => {
    expect(isReservedIngestionKeyAttribute(key)).toBe(false);
  });
});

describe("applyIngestionKeyStamp", () => {
  test("every forged spelling is removed and the authenticated key is the only value left", () => {
    const logRow: JSONObject = row({
      [INGESTION_KEY_ATTRIBUTE]: FORGED,
      [`resource.${INGESTION_KEY_ATTRIBUTE}`]: FORGED,
      [`scope.${INGESTION_KEY_ATTRIBUTE}`]: FORGED,
      "resource.ONEUPTIME.INGESTION_KEY.ID": FORGED,
      "resource.kugelaudio.edge.source": "ngf-syslog-v1",
    });

    expect(applyIngestionKeyStamp(logRow, KEY_ID)).toBe(4);
    expect(logRow["attributes"]).toEqual({
      "resource.kugelaudio.edge.source": "ngf-syslog-v1",
      [INGESTION_KEY_ATTRIBUTE]: KEY_ID,
    });
    expect(logRow["attributeKeys"]).toEqual([
      "resource.kugelaudio.edge.source",
      INGESTION_KEY_ATTRIBUTE,
    ]);
    expect(JSON.stringify(logRow)).not.toContain(FORGED);
  });

  test("a path without an authenticated key stores no stamp at all, never the payload's", () => {
    const logRow: JSONObject = row({
      [INGESTION_KEY_ATTRIBUTE]: FORGED,
      "syslog.hostname": "edge-1",
    });

    expect(applyIngestionKeyStamp(logRow, null)).toBe(1);
    expect(logRow["attributes"]).toEqual({ "syslog.hostname": "edge-1" });
    expect(logRow["attributeKeys"]).toEqual(["syslog.hostname"]);
  });

  test("a stale attributeKeys entry is dropped even when the attribute itself is gone", () => {
    const logRow: JSONObject = {
      attributes: { "service.name": "api" },
      attributeKeys: ["service.name", `resource.${INGESTION_KEY_ATTRIBUTE}`],
    };

    applyIngestionKeyStamp(logRow, KEY_ID);

    expect(logRow["attributeKeys"]).toEqual([
      "service.name",
      INGESTION_KEY_ATTRIBUTE,
    ]);
  });

  test("a row without attribute maps gets both, so the stamp always has a home", () => {
    for (const attributes of [undefined, null, "forged", [FORGED]]) {
      const logRow: JSONObject = { attributes } as unknown as JSONObject;

      applyIngestionKeyStamp(logRow, KEY_ID);

      expect(logRow["attributes"]).toEqual({
        [INGESTION_KEY_ATTRIBUTE]: KEY_ID,
      });
      expect(logRow["attributeKeys"]).toEqual([INGESTION_KEY_ATTRIBUTE]);
    }
  });

  test("a row with nothing reserved is left as it was apart from the stamp", () => {
    const logRow: JSONObject = row({
      "service.name": "api",
      "http.status": 200,
    });

    expect(applyIngestionKeyStamp(logRow, null)).toBe(0);
    expect(logRow).toEqual(row({ "service.name": "api", "http.status": 200 }));
  });
});
