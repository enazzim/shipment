-- v1.3: 통장별 시작 잔액, 통장 간 이체(출금·입금 두 줄을 transfer_id 로 묶는다)
ALTER TABLE bank_account ADD COLUMN opening_balance BIGINT NOT NULL DEFAULT 0;
ALTER TABLE ledger_entry ADD COLUMN transfer_id BIGINT NULL;
CREATE INDEX ix_ledger_transfer ON ledger_entry(transfer_id);
