-- 계획서 v1.5: 정산은 정산 기간 단위 일괄 처리. 정산 1건 = 회원 × 정산 기간(여러 선별일을 합산).
--   settlement_batch   : 한 번의 일괄 정산(정산 기간, 평균 시세를 낸 공판 결과 기간, 그때의 평균 시세)
--   settlement.batch_id: 이 정산이 속한 일괄 정산(이전 정산은 NULL)
--   settlement_receipt : 정산 1건에 합산된 선별 건(receipt). settlement.receipt_id 는 그중 가장 이른 선별 건(기준 건)
--   needs_resettle     : 입금 처리 전에 선별 수량을 고쳐 정산 금액이 맞지 않게 된 정산(재정산 전에는 입금 처리 불가)
CREATE TABLE settlement_batch (
    id           BIGINT AUTO_INCREMENT PRIMARY KEY,
    settle_date  DATE          NOT NULL,
    period_from  DATE          NOT NULL,       -- 선별 기간(첫 선별일)
    period_to    DATE          NOT NULL,       -- 선별 기간(마지막 선별일)
    auction_from DATE          NOT NULL,       -- 평균 시세에 쓴 공판 결과 기간
    auction_to   DATE          NOT NULL,
    avg_prices   VARCHAR(1000) NOT NULL,       -- 등급 코드 → 평균 시세(확정 당시 값)
    status       VARCHAR(16)   NOT NULL DEFAULT 'CONFIRMED',   -- CONFIRMED / CANCELLED
    reason       VARCHAR(200),
    created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE settlement ADD COLUMN batch_id BIGINT NULL;
ALTER TABLE settlement ADD COLUMN period_from DATE NULL;
ALTER TABLE settlement ADD COLUMN period_to DATE NULL;
ALTER TABLE settlement ADD COLUMN needs_resettle BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE settlement ADD CONSTRAINT fk_st_batch FOREIGN KEY (batch_id) REFERENCES settlement_batch(id);
CREATE INDEX ix_settlement_batch ON settlement(batch_id);

CREATE TABLE settlement_receipt (
    settlement_id BIGINT NOT NULL,
    receipt_id    BIGINT NOT NULL,
    PRIMARY KEY (settlement_id, receipt_id),
    CONSTRAINT fk_sr_settlement FOREIGN KEY (settlement_id) REFERENCES settlement(id) ON DELETE CASCADE,
    CONSTRAINT fk_sr_receipt FOREIGN KEY (receipt_id) REFERENCES receipt(id)
);
CREATE INDEX ix_sr_receipt ON settlement_receipt(receipt_id);

-- 이전 방식(입고 1건 = 정산 1건)의 정산도 같은 구조로 읽히게 옮긴다.
INSERT INTO settlement_receipt (settlement_id, receipt_id) SELECT id, receipt_id FROM settlement;
UPDATE settlement s JOIN receipt r ON r.id = s.receipt_id SET s.period_from = r.receipt_date, s.period_to = r.receipt_date;
