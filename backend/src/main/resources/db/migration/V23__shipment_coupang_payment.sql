-- F13 출하 콘티·쿠팡 입금 관리.
-- 쿠팡 입금(수금) 1건. 쿠팡이 알려 준 출고일의 콘티들이 shipment_line.payment_id 로 이 입금에 연결되고, 장부(ledger_entry)에 입금 줄이 함께 만들어진다.
CREATE TABLE coupang_payment (
    id         BIGINT AUTO_INCREMENT PRIMARY KEY,
    pay_date   DATE         NOT NULL,
    account_id BIGINT       NOT NULL,
    amount     BIGINT       NOT NULL,
    ledger_id  BIGINT       NULL,
    memo       VARCHAR(200) NULL,
    created_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_cp_account FOREIGN KEY (account_id) REFERENCES bank_account(id)
);
CREATE INDEX ix_cp_date ON coupang_payment(pay_date);

-- 출하 줄: 선별 입력의 이마트·쿠팡 줄(receipt_line)마다 1개. 수량은 receipt_line.input_qty 를 그대로 쓰고 여기에는 복사하지 않는다.
-- ship_date = 출하일(기본 선별일, 수정 가능). payment_id = 쿠팡 입금(지급 완료) 연결. settlement_id = 이 줄이 들어간 정산(쿠팡만 사용).
CREATE TABLE shipment_line (
    receipt_id      BIGINT NOT NULL,
    outlet_grade_id BIGINT NOT NULL,
    ship_date       DATE   NOT NULL,
    payment_id      BIGINT NULL,
    settlement_id   BIGINT NULL,
    PRIMARY KEY (receipt_id, outlet_grade_id),
    CONSTRAINT fk_sl_receipt FOREIGN KEY (receipt_id) REFERENCES receipt(id) ON DELETE CASCADE,
    CONSTRAINT fk_sl_outlet FOREIGN KEY (outlet_grade_id) REFERENCES outlet_grade(id),
    CONSTRAINT fk_sl_payment FOREIGN KEY (payment_id) REFERENCES coupang_payment(id)
);
CREATE INDEX ix_sl_ship ON shipment_line(ship_date);
CREATE INDEX ix_sl_payment ON shipment_line(payment_id);
CREATE INDEX ix_sl_settlement ON shipment_line(settlement_id);

-- 기존 선별 데이터: 이마트·쿠팡(출고처 그룹 기준) 줄을 출하 줄로 만든다. 출하일 = 선별일, 지급 상태는 미지급.
-- 이미 확정된 정산에 들어간 줄은 그 정산 번호를 채워 '정산 완료'로 표시한다(입금 기록은 없다).
INSERT INTO shipment_line (receipt_id, outlet_grade_id, ship_date, settlement_id)
SELECT rl.receipt_id, rl.outlet_grade_id, r.receipt_date,
       (SELECT MAX(sr.settlement_id) FROM settlement_receipt sr JOIN settlement s ON s.id = sr.settlement_id
         WHERE sr.receipt_id = r.id AND s.status = 'CONFIRMED')
  FROM receipt_line rl
  JOIN receipt r ON r.id = rl.receipt_id
  JOIN outlet_grade o ON o.id = rl.outlet_grade_id
 WHERE o.group_code IN ('NH_DIRECT', 'DISTRIBUTOR_SETTLED');
