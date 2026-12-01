-- 간단 장부(F10): 월급·운송비 지급은 법인통장 지출(ledger_entry)과 연결해 두고, 지급 취소 때 함께 지운다.
ALTER TABLE wage_payment ADD COLUMN ledger_id BIGINT NULL;
ALTER TABLE transport_payment ADD COLUMN ledger_id BIGINT NULL;
