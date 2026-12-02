import { MessageRuleExtractor } from "../../../wisdom/semantic/extractors/message-rule.extractor";
import { EntityType } from "../../../wisdom/shared/enums/entity-type.enum";

describe("MessageRuleExtractor - Japanese ordinal selection", () => {
  const extractor = new MessageRuleExtractor();

  test.each([
    ["一番目をお願いします", "first"],
    ["二番目にします", "second"],
    ["三番目を選びます", "third"],
    ["最初の宿泊施設を予約したいです", "first"],
  ])("%s should resolve to %s", (message, expected) => {
    const entities = extractor.extractEntities(message);

    expect(
      entities.find((entity) => entity.type === EntityType.ORDINAL)?.value
    ).toBe(expected);
  });

  test("Japanese ordinal selection should detect CREATE_BOOKING", () => {
    const result = extractor.extract("一番目をお願いします");

    expect(result).not.toBeNull();
    expect(result?.action.type).toBe("CREATE_BOOKING");
  });
});
