-- 기준정보 초기값 (2026-11 인터뷰·서면 답변 기준). 반장님이 화면에서 수정 가능.

INSERT INTO outlet_grade (code, name, group_code, boxes_per_unit, unit_label, size_note, sort_order) VALUES
 ('EMART',     '이마트', 'NH_DIRECT',           1, '콘티', '18cm 이상',  10),
 ('CP1',       '쿠팡1',  'DISTRIBUTOR_SETTLED', 2, '콘티', '16~18cm',    20),
 ('CP2',       '쿠팡2',  'DISTRIBUTOR_SETTLED', 2, '콘티', '16cm 이하',  30),
 ('A_SPECIAL', 'A특',    'MARKET_GRADE',        1, '박스', NULL,         40),
 ('SPECIAL',   '특',     'MARKET_GRADE',        1, '박스', NULL,         50),
 ('SPECIAL1',  '1특',    'MARKET_GRADE',        1, '박스', NULL,         60),
 ('SPECIAL2',  '2특',    'MARKET_GRADE',        1, '박스', NULL,         70),
 ('HIGH',      '상',     'MARKET_GRADE',        1, '박스', NULL,         80),
 ('NORMAL',    '보통',   'MARKET_GRADE',        1, '박스', '제일 하품',  90),
 ('ETC',       '기타',   'MARKET_GRADE',        1, '박스', '특별한 것', 100);

INSERT INTO rate_policy (rate_type, value, effective_from, memo) VALUES
 ('SORTING',       500,    '2025-10-01', '선별비/박스 (2027년 인상 예정)'),
 ('PACKING_BOX',   650,    '2025-10-01', '작목반 종이박스 1개'),
 ('FREIGHT',       700,    '2025-10-01', '화물비/박스 (쿠팡·공판장)'),
 ('COMMISSION',    0.07,   '2025-10-01', '공판장 수수료율'),
 ('TRANSPORT',     330,    '2025-10-01', '농가→선별장 운송비/박스'),
 ('MEMBERSHIP',    30000,  '2025-10-01', '월회비'),
 ('NH_COMMISSION', 0.10,   '2025-10-01', '이마트 농협 수수료(참고)');

INSERT INTO app_setting (setting_key, setting_value) VALUES
 ('commission.rounding',   'TEN_HALF_UP'),   -- 수수료: 1원 자리 반올림 → 10원 단위 (9장 확인 사항)
 ('avgprice.rounding',     'TEN_DOWN'),      -- 공판장 평균 시세: 10원 미만 절사
 ('avgprice.window.days',  '7'),             -- 입고일부터 며칠간의 공판 결과로 평균을 낼지
 ('incu.loss.tolerance',   '0.10'),          -- 인큐 대비 출하 허용 손실률
 ('incu.lag.days',         '10'),
 ('fiscal.year.start',     '07');

INSERT INTO issuer (name, is_default) VALUES ('황소작목반', TRUE), ('농업회사법인 진주농원', FALSE);

INSERT INTO market (name) VALUES ('대구'), ('서울'), ('진주'), ('대전'), ('부산');

INSERT INTO material_item (supplier, name, perforation, sheets_per_box, expected_boxes) VALUES
 ('동보', '동보 인큐 3타공', '3타공', 3000, 150),
 ('동보', '동보 인큐 6타공', '6타공', 3000, 150),
 ('청우', '청우 인큐 3타공', '3타공', 4000, 200),
 ('청우', '청우 인큐 6타공', '6타공', 4000, 200);
