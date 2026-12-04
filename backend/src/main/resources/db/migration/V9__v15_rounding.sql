-- 계획서 v1.5: 끝수는 원 미만 버림(평균 시세·수수료·금액 모두).
-- 평균 시세 기간(avgprice.window.days)은 정산 기간 전체를 쓰므로 더 이상 쓰지 않는다.
UPDATE app_setting SET setting_value = 'NONE' WHERE setting_key IN ('commission.rounding', 'avgprice.rounding');
