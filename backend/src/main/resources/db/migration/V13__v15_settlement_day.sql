-- 정산서의 '선별일별 박스 내역'을 확정 당시 그대로 보관한다(나중에 선별 수량을 고쳐도 확정된 정산서는 그대로 나온다).
CREATE TABLE settlement_day (
    settlement_id   BIGINT NOT NULL,
    day             DATE   NOT NULL,
    outlet_grade_id BIGINT NOT NULL,
    input_qty       INT    NOT NULL,       -- 입력 단위 수량(이마트·쿠팡은 콘티, 공판장은 박스)
    PRIMARY KEY (settlement_id, day, outlet_grade_id),
    CONSTRAINT fk_sday_settlement FOREIGN KEY (settlement_id) REFERENCES settlement(id) ON DELETE CASCADE,
    CONSTRAINT fk_sday_outlet FOREIGN KEY (outlet_grade_id) REFERENCES outlet_grade(id)
);

-- 이전 방식(입고 1건 = 정산 1건)의 정산도 같은 모양으로 읽히게 현재 선별 기록에서 채운다.
INSERT INTO settlement_day (settlement_id, day, outlet_grade_id, input_qty)
SELECT sr.settlement_id, r.receipt_date, rl.outlet_grade_id, SUM(rl.input_qty)
  FROM settlement_receipt sr
  JOIN receipt r ON r.id = sr.receipt_id
  JOIN receipt_line rl ON rl.receipt_id = r.id
 GROUP BY sr.settlement_id, r.receipt_date, rl.outlet_grade_id;
