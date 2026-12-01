-- 황소작목반 출하·정산 관리 시스템 스키마 (MariaDB 11.8)
-- 금액은 원 단위 정수(BIGINT). 확정된 정산은 단가·금액 스냅샷을 그대로 보관한다.

-- ───────── 회원 ─────────
CREATE TABLE member (
    id                BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_no         INT          NOT NULL,                 -- 정산서 표시 번호(재가입 시 예전 번호 복원)
    name              VARCHAR(40)  NOT NULL,                 -- 동명이인 가능 → 모든 거래는 id 로 연결
    address           VARCHAR(200),
    farm_no           VARCHAR(40),                           -- 농장번호
    area_pyeong       INT,                                   -- 평수
    crop              VARCHAR(60),                           -- 농작물 종류
    bank_name         VARCHAR(40),
    bank_account      VARCHAR(60),
    phone             VARCHAR(30),
    status            VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE',  -- ACTIVE / WITHDRAWN
    joined_at         DATE         NOT NULL,
    withdrawn_at      DATE,
    entry_fee_paid    BIGINT       NOT NULL DEFAULT 0,         -- 입회비(50만 원) 납부액
    transport_applied BOOLEAN      NOT NULL DEFAULT FALSE,     -- 농가→선별장 운송 이용
    transporter_name  VARCHAR(40),                           -- 운송자(회원 또는 외부인)
    last_fee_month    CHAR(7),                               -- 마지막으로 회비를 공제한 달 'YYYY-MM'
    sort_order        INT          NOT NULL DEFAULT 0,
    created_at        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
CREATE INDEX ix_member_status ON member(status, sort_order);

CREATE TABLE member_status_history (
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_id   BIGINT      NOT NULL,
    status      VARCHAR(16) NOT NULL,          -- JOINED / WITHDRAWN / REJOINED
    changed_at  DATE        NOT NULL,
    reason      VARCHAR(200),
    CONSTRAINT fk_msh_member FOREIGN KEY (member_id) REFERENCES member(id)
);

-- ───────── 기준정보 ─────────
CREATE TABLE outlet_grade (
    id             BIGINT AUTO_INCREMENT PRIMARY KEY,
    code           VARCHAR(20)  NOT NULL UNIQUE,
    name           VARCHAR(20)  NOT NULL,
    group_code     VARCHAR(24)  NOT NULL,      -- NH_DIRECT / DISTRIBUTOR_SETTLED / MARKET_GRADE
    boxes_per_unit INT          NOT NULL DEFAULT 1,  -- 입력 단위 1개당 환산 박스(쿠팡 콘티=2)
    unit_label     VARCHAR(10)  NOT NULL DEFAULT '박스',
    size_note      VARCHAR(40),                -- 18cm 이상 등
    sort_order     INT          NOT NULL,      -- 정산서 표시 순서(유통업체 먼저)
    active         BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE rate_policy (
    id             BIGINT AUTO_INCREMENT PRIMARY KEY,
    rate_type      VARCHAR(24)    NOT NULL,    -- SORTING / PACKING_BOX / FREIGHT / COMMISSION / TRANSPORT / MEMBERSHIP / NH_COMMISSION
    value          DECIMAL(14,4)  NOT NULL,
    effective_from DATE           NOT NULL,
    memo           VARCHAR(200),
    UNIQUE KEY uk_rate (rate_type, effective_from)
);

CREATE TABLE app_setting (
    setting_key   VARCHAR(60) PRIMARY KEY,
    setting_value VARCHAR(400) NOT NULL
);

CREATE TABLE issuer (                       -- 정산서 발행 명의
    id             BIGINT AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(60) NOT NULL,
    representative VARCHAR(40),
    address        VARCHAR(200),
    phone          VARCHAR(30),
    is_default     BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE market (                       -- 공판장
    id     BIGINT AUTO_INCREMENT PRIMARY KEY,
    name   VARCHAR(40) NOT NULL UNIQUE,
    active BOOLEAN     NOT NULL DEFAULT TRUE
);

-- ───────── 시세 ─────────
CREATE TABLE weekly_price (                 -- 이마트·쿠팡 주간 시세(화~다음 주 월)
    id              BIGINT AUTO_INCREMENT PRIMARY KEY,
    outlet_grade_id BIGINT NOT NULL,
    week_start      DATE   NOT NULL,        -- 화요일
    price           BIGINT NOT NULL,        -- 환산 박스 1개당
    UNIQUE KEY uk_weekly (outlet_grade_id, week_start),
    CONSTRAINT fk_wp_outlet FOREIGN KEY (outlet_grade_id) REFERENCES outlet_grade(id)
);

CREATE TABLE auction_result (               -- 공판장 팩스 결과
    id              BIGINT AUTO_INCREMENT PRIMARY KEY,
    sale_date       DATE   NOT NULL,
    market_id       BIGINT NOT NULL,
    outlet_grade_id BIGINT NOT NULL,
    boxes           INT    NOT NULL,
    unit_price      BIGINT NOT NULL,
    amount          BIGINT NOT NULL,
    memo            VARCHAR(200),
    created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_ar_market FOREIGN KEY (market_id) REFERENCES market(id),
    CONSTRAINT fk_ar_outlet FOREIGN KEY (outlet_grade_id) REFERENCES outlet_grade(id)
);
CREATE INDEX ix_auction_date ON auction_result(sale_date, outlet_grade_id);

-- ───────── 입고(선별장 수기 장부) ─────────
CREATE TABLE receipt (
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_id     BIGINT      NOT NULL,
    receipt_date  DATE        NOT NULL,
    seq           INT         NOT NULL DEFAULT 1,     -- 같은 날 두 번째 반입 = 2
    packing_boxes INT         NOT NULL DEFAULT 0,     -- 작목반 종이박스 사용 수(박스비)
    status        VARCHAR(16) NOT NULL DEFAULT 'OPEN',  -- OPEN / SETTLED
    memo          VARCHAR(200),
    UNIQUE KEY uk_receipt (member_id, receipt_date, seq),
    CONSTRAINT fk_rc_member FOREIGN KEY (member_id) REFERENCES member(id)
);
CREATE INDEX ix_receipt_date ON receipt(receipt_date, status);

CREATE TABLE receipt_line (
    receipt_id      BIGINT NOT NULL,
    outlet_grade_id BIGINT NOT NULL,
    input_qty       INT    NOT NULL,          -- 콘티 수 또는 박스 수(입력 단위 그대로)
    PRIMARY KEY (receipt_id, outlet_grade_id),
    CONSTRAINT fk_rl_receipt FOREIGN KEY (receipt_id) REFERENCES receipt(id) ON DELETE CASCADE,
    CONSTRAINT fk_rl_outlet FOREIGN KEY (outlet_grade_id) REFERENCES outlet_grade(id)
);

-- ───────── 정산(확정 스냅샷) ─────────
CREATE TABLE settlement (
    id                  BIGINT AUTO_INCREMENT PRIMARY KEY,
    receipt_id          BIGINT      NOT NULL,
    member_id           BIGINT      NOT NULL,
    settle_date         DATE        NOT NULL,
    revision            INT         NOT NULL DEFAULT 1,   -- 재정산 시 +1
    status              VARCHAR(16) NOT NULL,             -- CONFIRMED / SUPERSEDED
    issuer_id           BIGINT,
    total_boxes         BIGINT      NOT NULL,
    sales_amount        BIGINT      NOT NULL,
    nh_reference_amount BIGINT      NOT NULL,
    deduction_total     BIGINT      NOT NULL,
    payout              BIGINT      NOT NULL,             -- 마이너스 가능
    carry_over          BIGINT      NOT NULL DEFAULT 0,   -- 다음 정산으로 넘길 금액
    rate_snapshot       VARCHAR(400) NOT NULL,            -- 적용 단가·요율(JSON 문자열)
    reason              VARCHAR(200),                     -- 재정산·수수료 제외 사유
    prev_fee_month      CHAR(7),                          -- 재정산 시 회비 공제 되돌리기용
    sent_at             TIMESTAMP NULL,                   -- 카톡 발송 표시
    transferred_at      TIMESTAMP NULL,                   -- 이체 완료 표시
    confirmed_at        TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_st_receipt FOREIGN KEY (receipt_id) REFERENCES receipt(id),
    CONSTRAINT fk_st_member FOREIGN KEY (member_id) REFERENCES member(id)
);
CREATE INDEX ix_settlement_member ON settlement(member_id, settle_date);
CREATE INDEX ix_settlement_date ON settlement(settle_date, status);

CREATE TABLE settlement_line (
    id                  BIGINT AUTO_INCREMENT PRIMARY KEY,
    settlement_id       BIGINT      NOT NULL,
    outlet_grade_id     BIGINT      NOT NULL,
    name                VARCHAR(20) NOT NULL,
    group_code          VARCHAR(24) NOT NULL,
    input_qty           INT         NOT NULL,
    boxes               BIGINT      NOT NULL,
    unit_price          BIGINT      NOT NULL,
    amount              BIGINT      NOT NULL,
    commission_excluded BOOLEAN     NOT NULL DEFAULT FALSE,
    sort_order          INT         NOT NULL,
    CONSTRAINT fk_sl_settlement FOREIGN KEY (settlement_id) REFERENCES settlement(id) ON DELETE CASCADE
);

CREATE TABLE settlement_deduction (
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    settlement_id BIGINT      NOT NULL,
    type          VARCHAR(24) NOT NULL,     -- SORTING / PACKING_BOX / FREIGHT / COMMISSION / TRANSPORT / MEMBERSHIP_FEE / INCU / CARRY_OVER / MANUAL
    memo          VARCHAR(200),
    qty           BIGINT NOT NULL DEFAULT 0,
    unit_price    BIGINT NOT NULL DEFAULT 0,
    amount        BIGINT NOT NULL,
    CONSTRAINT fk_sd_settlement FOREIGN KEY (settlement_id) REFERENCES settlement(id) ON DELETE CASCADE
);

CREATE TABLE carry_over (                   -- 마이너스 입금액 이월
    id                    BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_id             BIGINT NOT NULL,
    from_settlement_id    BIGINT NOT NULL,
    amount                BIGINT NOT NULL,
    applied_settlement_id BIGINT,           -- 차감된 정산(없으면 미차감)
    CONSTRAINT fk_co_member FOREIGN KEY (member_id) REFERENCES member(id)
);

-- ───────── 인큐 자재 ─────────
CREATE TABLE material_item (
    id             BIGINT AUTO_INCREMENT PRIMARY KEY,
    supplier       VARCHAR(40) NOT NULL,       -- 동보 / 청우
    name           VARCHAR(60) NOT NULL,
    perforation    VARCHAR(10),                -- 3타공 / 6타공
    sheets_per_box INT         NOT NULL,       -- 3,000 / 4,000
    expected_boxes INT         NOT NULL,       -- 인큐 1박스당 예상 애호박 박스(150 / 200)
    active         BOOLEAN     NOT NULL DEFAULT TRUE
);

CREATE TABLE material_price (               -- 매입가·판매가 이력(다음 출고부터 적용)
    id             BIGINT AUTO_INCREMENT PRIMARY KEY,
    item_id        BIGINT NOT NULL,
    purchase_price BIGINT NOT NULL,
    sale_price     BIGINT NOT NULL,
    effective_from DATE   NOT NULL,
    CONSTRAINT fk_mp_item FOREIGN KEY (item_id) REFERENCES material_item(id)
);

CREATE TABLE material_purchase (
    id         BIGINT AUTO_INCREMENT PRIMARY KEY,
    item_id    BIGINT NOT NULL,
    in_date    DATE   NOT NULL,
    boxes      INT    NOT NULL,
    unit_price BIGINT NOT NULL,
    amount     BIGINT NOT NULL,
    memo       VARCHAR(200),
    CONSTRAINT fk_mpu_item FOREIGN KEY (item_id) REFERENCES material_item(id)
);

CREATE TABLE supplier_payment (
    id       BIGINT AUTO_INCREMENT PRIMARY KEY,
    supplier VARCHAR(40) NOT NULL,
    pay_date DATE        NOT NULL,
    amount   BIGINT      NOT NULL,
    memo     VARCHAR(200)
);

CREATE TABLE material_issue (               -- 회원 출고
    id            BIGINT AUTO_INCREMENT PRIMARY KEY,
    item_id       BIGINT  NOT NULL,
    member_id     BIGINT  NOT NULL,
    issue_date    DATE    NOT NULL,
    boxes         INT     NOT NULL,
    unit_price    BIGINT  NOT NULL,
    amount        BIGINT  NOT NULL,
    paid_direct   BOOLEAN NOT NULL DEFAULT FALSE,   -- 직접 납부
    settlement_id BIGINT,                           -- 기타 공제로 차감된 정산
    CONSTRAINT fk_mi_item FOREIGN KEY (item_id) REFERENCES material_item(id),
    CONSTRAINT fk_mi_member FOREIGN KEY (member_id) REFERENCES member(id)
);

CREATE TABLE stocktake (                    -- 재고 실사(4~5일마다)
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    item_id     BIGINT NOT NULL,
    count_date  DATE   NOT NULL,
    book_qty    INT    NOT NULL,
    actual_qty  INT    NOT NULL,
    memo        VARCHAR(200),
    CONSTRAINT fk_stk_item FOREIGN KEY (item_id) REFERENCES material_item(id)
);

-- ───────── 간단 장부 ─────────
CREATE TABLE ledger_entry (                 -- 법인통장 수입·지출
    id           BIGINT AUTO_INCREMENT PRIMARY KEY,
    entry_date   DATE         NOT NULL,
    direction    VARCHAR(4)   NOT NULL,     -- IN / OUT
    category     VARCHAR(40)  NOT NULL,     -- 운영비-전기료, 입회비, 찬조금, 보조금, 인건비, 운송비 ...
    amount       BIGINT       NOT NULL,
    member_id    BIGINT,
    memo         VARCHAR(200),
    receipt_file VARCHAR(260),              -- 영수증 사진 경로(선택)
    created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ix_ledger_date ON ledger_entry(entry_date);

CREATE TABLE worker (                       -- 선별 인력
    id             BIGINT AUTO_INCREMENT PRIMARY KEY,
    name           VARCHAR(40) NOT NULL,
    monthly_salary BIGINT      NOT NULL,     -- 190만 원
    active         BOOLEAN     NOT NULL DEFAULT TRUE
);

CREATE TABLE wage_payment (
    id         BIGINT AUTO_INCREMENT PRIMARY KEY,
    worker_id  BIGINT NOT NULL,
    pay_month  CHAR(7) NOT NULL,
    amount     BIGINT NOT NULL,
    paid_at    DATE,
    CONSTRAINT fk_wp_worker FOREIGN KEY (worker_id) REFERENCES worker(id),
    UNIQUE KEY uk_wage (worker_id, pay_month)
);

CREATE TABLE transport_payment (            -- 운송비 월말 지급
    id               BIGINT AUTO_INCREMENT PRIMARY KEY,
    transporter_name VARCHAR(40) NOT NULL,
    pay_month        CHAR(7)     NOT NULL,
    boxes            BIGINT      NOT NULL,
    amount           BIGINT      NOT NULL,
    paid_at          DATE,
    UNIQUE KEY uk_transport (transporter_name, pay_month)
);

-- ───────── 변경 이력 ─────────
CREATE TABLE audit_log (
    id          BIGINT AUTO_INCREMENT PRIMARY KEY,
    entity      VARCHAR(40) NOT NULL,
    entity_id   BIGINT      NOT NULL,
    action      VARCHAR(20) NOT NULL,
    before_json TEXT,
    after_json  TEXT,
    at          TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP
);
