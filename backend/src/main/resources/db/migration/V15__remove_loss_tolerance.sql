-- v1.6: 인큐 대비 출하 비교에 손실 허용률을 두지 않는다(회원별 차이만 표시). 쓰지 않는 설정값 삭제
DELETE FROM app_setting WHERE setting_key = 'incu.loss.tolerance';
