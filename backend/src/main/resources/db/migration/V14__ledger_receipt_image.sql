-- 영수증 사진(여러 장). 사진은 줄여서 DB 에 저장하므로 매일 자동 백업·복구에 그대로 들어간다.
CREATE TABLE ledger_receipt_image (
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    entry_id      BIGINT       NOT NULL,
    original_name VARCHAR(200),
    width         INT          NOT NULL,
    height        INT          NOT NULL,
    size_bytes    INT          NOT NULL,
    data          LONGBLOB     NOT NULL,      -- 긴 변 1,600px 이하 JPEG
    thumb         MEDIUMBLOB   NOT NULL,      -- 긴 변 320px JPEG(목록용)
    created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_lri_entry FOREIGN KEY (entry_id) REFERENCES ledger_entry(id) ON DELETE CASCADE
);
CREATE INDEX ix_lri_entry ON ledger_receipt_image(entry_id);
