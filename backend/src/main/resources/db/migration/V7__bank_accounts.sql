-- v1.3: 통장 여러 개. 기존 입출금은 모두 기본 통장(법인통장)으로 옮긴다.
CREATE TABLE bank_account (
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(40)  NOT NULL,                 -- 화면에 보이는 이름(예: 법인통장, 개인통장-반장)
    kind        VARCHAR(12)  NOT NULL DEFAULT 'CORPORATE',   -- CORPORATE 법인 / PERSONAL 개인
    bank_name   VARCHAR(30),
    account_no  VARCHAR(40),
    is_default  BOOLEAN      NOT NULL DEFAULT FALSE,   -- 월급·운송비·입회비 등 자동 기록이 들어가는 통장(하나)
    active      BOOLEAN      NOT NULL DEFAULT TRUE,
    sort_order  INT          NOT NULL DEFAULT 0,
    UNIQUE KEY uk_bank_name (name)
);
INSERT INTO bank_account (id, name, kind, is_default, sort_order) VALUES (1, '법인통장', 'CORPORATE', TRUE, 1);

ALTER TABLE ledger_entry ADD COLUMN account_id BIGINT NOT NULL DEFAULT 1;
ALTER TABLE ledger_entry ADD CONSTRAINT fk_ledger_account FOREIGN KEY (account_id) REFERENCES bank_account(id);
CREATE INDEX ix_ledger_account ON ledger_entry(account_id, entry_date);
