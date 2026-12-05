-- v1.7: 인큐는 박스가 아니라 금액으로 공제한다. 정산 때 반장님이 입력한 금액을 먼저 가져간 출고분부터 나눠 기록한다.
-- 예전에 장수로 기록한 공제는 출고 때의 박스 단가 ÷ 박스당 매수 × 장수(원 미만 버림)로 금액으로 바꾼다.
ALTER TABLE incu_deduction ADD COLUMN amount BIGINT NOT NULL DEFAULT 0;
UPDATE incu_deduction d
  JOIN material_issue x ON x.id = d.issue_id
  JOIN material_item it ON it.id = x.item_id
   SET d.amount = FLOOR(d.sheets * x.unit_price / it.sheets_per_box);
ALTER TABLE incu_deduction DROP COLUMN sheets;
