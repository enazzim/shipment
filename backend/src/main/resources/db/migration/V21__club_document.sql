-- 작목반 문서함(F12): 회칙·총회 회의록·지원사업 서류 등을 올려 보관한다.
-- 파일은 DB 에 저장하므로 매일 자동 백업·복구에 그대로 들어간다. 큰 파일도 한 번에 보내지 않도록 2MB 조각으로 나눠 저장한다.
CREATE TABLE doc_category (
    id         BIGINT AUTO_INCREMENT PRIMARY KEY,
    name       VARCHAR(30)  NOT NULL UNIQUE,
    sort_order INT          NOT NULL DEFAULT 0,
    active     BOOLEAN      NOT NULL DEFAULT TRUE,
    notice     VARCHAR(200) NULL                       -- 이 종류의 문서를 올린 뒤 보여 줄 안내(예: 회칙 → 기준정보 단가 확인)
);
INSERT INTO doc_category (name, sort_order, notice) VALUES
    ('회칙', 1, '회칙에 회비·입회비 같은 금액이 있으면 [기준정보]의 단가도 함께 확인해 주세요(문서 내용은 정산 단가에 자동으로 반영되지 않습니다).'),
    ('총회 회의록', 2, NULL),
    ('지원사업 서류', 3, NULL),
    ('계약서', 4, NULL),
    ('기타', 5, NULL);

CREATE TABLE club_document (
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    category_id BIGINT       NOT NULL,
    title       VARCHAR(100) NOT NULL,
    doc_date    DATE         NULL,                      -- 문서 일자(시행일·회의일 등)
    memo        VARCHAR(500) NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_cd_category FOREIGN KEY (category_id) REFERENCES doc_category(id)
);
CREATE INDEX ix_cd_category_date ON club_document(category_id, doc_date);

-- 새 버전을 올려도 예전 버전은 이력으로 남는다(회칙 개정 이력 등). 버전마다 파일 여러 개.
CREATE TABLE club_document_version (
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    document_id BIGINT       NOT NULL,
    version_no  INT          NOT NULL,
    note        VARCHAR(200) NULL,                      -- 이 버전에서 바뀐 내용(개정 사유 등)
    uploaded_at TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_cdv UNIQUE (document_id, version_no),
    CONSTRAINT fk_cdv_document FOREIGN KEY (document_id) REFERENCES club_document(id) ON DELETE CASCADE
);

CREATE TABLE club_document_file (
    id           BIGINT AUTO_INCREMENT PRIMARY KEY,
    version_id   BIGINT       NOT NULL,
    file_name    VARCHAR(200) NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    size_bytes   BIGINT       NOT NULL,
    CONSTRAINT fk_cdf_version FOREIGN KEY (version_id) REFERENCES club_document_version(id) ON DELETE CASCADE
);
CREATE INDEX ix_cdf_version ON club_document_file(version_id);

CREATE TABLE club_document_chunk (
    file_id BIGINT     NOT NULL,
    seq     INT        NOT NULL,
    data    MEDIUMBLOB NOT NULL,
    PRIMARY KEY (file_id, seq),
    CONSTRAINT fk_cdc_file FOREIGN KEY (file_id) REFERENCES club_document_file(id) ON DELETE CASCADE
);
