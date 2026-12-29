import { describe, expect, test } from "bun:test";
import { validateAiBaseUrl } from "@/lib/ai/ai-gateway.server";
import { importSalesFromCsv } from "@/lib/report/importSalesCsv";
import { storagePathBelongsToInspection } from "@/lib/report/photo-storage";

describe("Batch 1 security and import fixes", () => {
  test("validateAiBaseUrl allows public HTTPS endpoints and blocks private/local SSRF targets", () => {
    expect(validateAiBaseUrl("https://api.openai.com/v1")).toBe("https://api.openai.com/v1");
    expect(validateAiBaseUrl("https://api.x.ai/v1")).toBe("https://api.x.ai/v1");

    const blocked = [
      "http://api.openai.com/v1",
      "https://localhost/v1",
      "https://sub.localhost/v1",
      "https://127.0.0.1/v1",
      "https://127.255.0.1/v1",
      "https://10.0.0.1/v1",
      "https://172.16.0.1/v1",
      "https://172.31.255.255/v1",
      "https://192.168.1.10/v1",
      "https://169.254.169.254/latest/meta-data",
      "https://0.0.0.0/v1",
      "https://[::1]/v1",
      "https://[fc00::1]/v1",
      "https://[fd12:3456::1]/v1",
      "https://[fe80::1]/v1",
      "https://[::ffff:127.0.0.1]/v1",
      "https://user:pass@api.openai.com/v1",
    ];
    for (const url of blocked) {
      expect(() => validateAiBaseUrl(url)).toThrow();
    }
  });

  test("importSalesFromCsv prioritizes exact headers, avoids mis-mapping Floor Area and Price/m2, and maps extended fields", () => {
    const csv = [
      "Property Address,Price/m2,Sale Price,Floor Area,Land Area,Sale Date,Beds,Baths,Cars,Passing Rent,Market Rent,Comments",
      "10 Industrial Way,$2500,$1500000,600,1200,2026-01-15,0,2,6,$90000,$105000,Good tilt-panel shed",
    ].join("\n");

    const res = importSalesFromCsv(csv);
    expect(res.sales.length).toBe(1);
    const s = res.sales[0]!;
    expect(s.address).toBe("10 Industrial Way");
    expect(s.salePrice).toBe("$1500000");
    expect(s.gla).toBe("600");
    expect(s.landArea).toBe("1200");
    expect(s.saleDate).toBe("2026-01-15");
    expect(s.beds).toBe("0");
    expect(s.baths).toBe("2");
    expect(s.cars).toBe("6");
    expect(s.passingRent).toBe("$90000");
    expect(s.marketRent).toBe("$105000");
    expect(s.comments).toBe("Good tilt-panel shed");
    expect(res.unmappedHeaders).toContain("Price/m2");
  });

  test("storagePathBelongsToInspection guards against deleting another job's shared photo", () => {
    expect(storagePathBelongsToInspection("user-1/insp-A/front.jpg", "insp-A")).toBe(true);
    expect(storagePathBelongsToInspection("insp-A/front.jpg", "insp-A")).toBe(true);
    expect(storagePathBelongsToInspection("user-1/insp-A/front.jpg", "insp-B")).toBe(false);
    expect(storagePathBelongsToInspection(undefined, "insp-A")).toBe(false);
  });
});
