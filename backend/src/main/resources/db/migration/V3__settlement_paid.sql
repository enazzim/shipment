-- 재정산 시 이미 이체한 금액을 이어서 추적한다(이중 지급 방지).
--   paid_before   : 이 입고에 대해 이 정산 이전에 이미 회원에게 보낸 금액(앞선 정산판이 이체 완료였다면 그 입금액)
--   supersedes_id : 이 정산이 대체한(또는 취소 후 다시 만든) 바로 앞 정산판
-- 이체 목록의 금액 = max(입금액, 0) − paid_before. 음수면 과지급이며 다음 정산에서 자동 차감한다.
ALTER TABLE settlement ADD COLUMN paid_before   BIGINT NOT NULL DEFAULT 0;
ALTER TABLE settlement ADD COLUMN supersedes_id BIGINT NULL;
CREATE INDEX ix_settlement_receipt ON settlement(receipt_id, id);
