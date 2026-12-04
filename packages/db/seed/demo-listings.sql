-- Porchlight — demo listings for the public demo (R8).
--
-- Every person and home here is fictional. Rows are marked is_demo = true and the web app
-- labels them "Example listing". The demo hosts cannot sign in (their password hash is not
-- a valid hash). Safe to run more than once: a host that already exists is skipped.
--
-- Usage: psql "$DATABASE_URL" -f packages/db/seed/demo-listings.sql
--        (on Supabase, run it with search_path = homebridge, extensions)

CREATE OR REPLACE FUNCTION pg_temp.demo_listing(
  p_email text, p_name text, p_gender gender, p_pref housemate_gender_preference,
  p_area text, p_household text, p_languages text[],
  p_title text, p_description text, p_district text, p_lat numeric, p_lng numeric,
  p_room room_type, p_private_bath boolean, p_amenities amenity[], p_access accessibility_feature[],
  p_rent int, p_utilities_included boolean, p_utilities int, p_deposit int,
  p_smoking household_smoking, p_pets boolean,
  p_sleep int, p_noise int, p_guests int, p_tidy int, p_interaction int, p_meals int,
  p_hours int, p_categories assistance_category[],
  p_from date, p_min int, p_max int,
  p_rules house_rule[], p_mandatory house_rule[]
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  uid uuid;
  lid uuid;
  r house_rule;
BEGIN
  IF EXISTS (SELECT 1 FROM app_user WHERE email = p_email) THEN
    RETURN;
  END IF;
  INSERT INTO app_user (email, password_hash, role, status, locale, age_confirmed_at, email_verified_at, is_demo)
  VALUES (p_email, '!demo-account-cannot-sign-in', 'HOST', 'ACTIVE', 'tr', now(), now(), true)
  RETURNING id INTO uid;
  INSERT INTO host_profile (user_id, display_name, general_area, languages, household_description,
                            gender, housemate_gender_preference, onboarding_step, onboarding_completed_at)
  VALUES (uid, p_name, p_area, p_languages, p_household, p_gender, p_pref, 3, now());
  INSERT INTO listing (
    host_id, status, title, description, city, district, room_type, furnished, private_bathroom,
    kitchen_access, amenities, accessibility_features, rent_monthly, utilities_included,
    utilities_estimate, other_monthly_charges, total_monthly_cost, deposit_amount,
    smoking_in_household, pets_in_household, household_sleep_schedule, household_noise_level,
    household_guest_frequency, household_tidiness, household_interaction_level, household_shared_meals,
    requested_assistance_level, requested_hours, requested_categories, available_from, min_months,
    max_months, public_lat, public_lng, published_at, is_demo, form_step)
  VALUES (
    uid, 'PUBLISHED', p_title, p_description, 'İstanbul', p_district, p_room, true, p_private_bath,
    true, p_amenities, p_access, p_rent, p_utilities_included,
    p_utilities, 0, p_rent + CASE WHEN p_utilities_included THEN 0 ELSE p_utilities END, p_deposit,
    p_smoking, p_pets, p_sleep, p_noise, p_guests, p_tidy, p_interaction, p_meals,
    CASE WHEN p_hours = 0 THEN 'COMPANIONSHIP_ONLY' WHEN p_hours <= 2 THEN 'HOURS_1_2'
         WHEN p_hours <= 4 THEN 'HOURS_3_4' ELSE 'HOURS_5_6' END::assistance_level,
    p_hours, p_categories, p_from, p_min, p_max, p_lat, p_lng, now(), true, 4)
  RETURNING id INTO lid;
  FOREACH r IN ARRAY p_rules LOOP
    INSERT INTO listing_rule (listing_id, rule, mandatory) VALUES (lid, r, r = ANY (p_mandatory));
  END LOOP;
  INSERT INTO status_transition (entity_type, entity_id, from_status, to_status, reason)
  VALUES ('LISTING', lid, NULL, 'PUBLISHED', 'DEMO_SEED');
END;
$$;

SELECT pg_temp.demo_listing(
  'demo-host-nermin@porchlight.example', 'Nermin', 'FEMALE', 'ANY',
  'Moda, Kadıköy', 'Emekli edebiyat öğretmeniyim, kedim yok ama çok kitabım var.', '{tr,en}',
  'Moda''da sakin, aydınlık oda', 'Vapura 10 dakika yürüme mesafesinde, sessiz bir sokakta, çalışma masalı ve geniş pencereli bir oda. Mutfak ortak, sabahları erken kalkarım.',
  'Kadıköy', 40.99, 29.029, 'SINGLE_ROOM', false, '{WIFI,WASHING_MACHINE,HEATING,DESK}', '{}',
  6500, false, 900, 6500, 'NONE', false,
  2, 2, 2, 4, 3, 3,
  3, '{GROCERY_SHOPPING,TECH_HELP}', '2027-01-15', 3, 12,
  '{QUIET_AFTER_22,NO_SHOES_INDOORS}', '{}');

SELECT pg_temp.demo_listing(
  'demo-host-husnu@porchlight.example', 'Hüsnü', 'MALE', 'ANY',
  'Abbasağa, Beşiktaş', 'Emekli denizciyim, akşamları sohbet etmeyi ve tavla oynamayı severim.', '{tr}',
  'Beşiktaş''ta faturalar dahil oda', 'Çarşıya ve otobüs duraklarına yakın, eşyalı bir oda. Faturalar kiraya dahil. Haftada iki kez kısa yürüyüşlere eşlik edecek birini arıyorum.',
  'Beşiktaş', 41.043, 29.007, 'SINGLE_ROOM', false, '{WIFI,HEATING,ELEVATOR}', '{ELEVATOR_ACCESS}',
  8000, true, 0, 8000, 'OUTSIDE', false,
  3, 3, 3, 3, 4, 4,
  2, '{WALKS,COMPANIONSHIP}', '2027-02-01', 4, null,
  '{GUESTS_WEEKENDS_ONLY}', '{}');

SELECT pg_temp.demo_listing(
  'demo-host-ayten@porchlight.example', 'Ayten', 'FEMALE', 'FEMALE',
  'Kuzguncuk, Üsküdar', 'Yalnız yaşıyorum, yemek yapmayı ve birlikte sofraya oturmayı severim.', '{tr}',
  'Kuzguncuk''ta bahçeli evde oda', 'Bahçeli iki katlı evin üst katında bir oda. Haftada birkaç akşam birlikte yemek yapıp yemeyi ve hafif ev işlerinde yardımlaşmayı istiyorum.',
  'Üsküdar', 41.023, 29.015, 'SINGLE_ROOM', false, '{WIFI,WASHING_MACHINE,BALCONY}', '{}',
  5000, false, 700, 5000, 'NONE', false,
  2, 1, 1, 4, 4, 5,
  5, '{SHARED_MEALS,LIGHT_HOUSEHOLD}', '2027-01-10', 6, 12,
  '{NO_OVERNIGHT_GUESTS,QUIET_AFTER_22,SHARED_CLEANING_ROTA}', '{NO_OVERNIGHT_GUESTS}');

SELECT pg_temp.demo_listing(
  'demo-host-kemal@porchlight.example', 'Kemal', 'MALE', 'ANY',
  'Ataşehir', 'Eşim Sevim ve kedimiz Pamuk ile yaşıyoruz. Çocuklarımız yurt dışında.', '{tr,de}',
  'Ataşehir''de geniş, oturma alanlı oda', 'Asansörlü binada, kendi oturma köşesi olan geniş bir oda. Yardım beklemiyoruz; evde biri olsun ve ara sıra sohbet edelim yeter. Evde bir kedi var.',
  'Ataşehir', 40.984, 29.107, 'ROOM_WITH_LIVING_AREA', false, '{WIFI,DISHWASHER,WASHING_MACHINE,AIR_CONDITIONING,ELEVATOR}', '{STEP_FREE_ENTRANCE,ELEVATOR_ACCESS}',
  7000, false, 1000, 7000, 'NONE', true,
  3, 3, 3, 3, 3, 2,
  0, '{}', '2027-01-20', 3, null,
  '{}', '{}');

SELECT pg_temp.demo_listing(
  'demo-host-gulsum@porchlight.example', 'Gülsüm', 'FEMALE', 'ANY',
  'Nişantaşı, Şişli', 'Emekli eczacıyım. Telefon ve bilgisayar konusunda biraz yardıma ihtiyacım oluyor.', '{tr,en,fr}',
  'Şişli''de kendi banyolu oda', 'Metroya 5 dakika, kendi banyosu olan sessiz bir oda. Haftada bir saat telefon ve bilgisayar işlerinde yardım istiyorum.',
  'Şişli', 41.06, 28.987, 'SINGLE_ROOM', true, '{WIFI,HEATING,DESK,ELEVATOR}', '{ELEVATOR_ACCESS}',
  9500, false, 1200, 9500, 'NONE', false,
  3, 2, 2, 5, 2, 2,
  1, '{TECH_HELP}', '2027-01-15', 6, 12,
  '{QUIET_AFTER_22,KITCHEN_HOURS}', '{QUIET_AFTER_22}');

SELECT pg_temp.demo_listing(
  'demo-host-orhan@porchlight.example', 'Orhan', 'MALE', 'ANY',
  'Maslak, Sarıyer', 'Dul ve emekli mühendisim. Bahçeyle uğraşırım, pazar alışverişinde yardım iyi olur.', '{tr,en}',
  'Sarıyer''de kampüslere yakın oda', 'Üniversite kampüslerine otobüsle 15 dakika. Haftada dört saat pazar alışverişi ve küçük işlerde yardım istiyorum. Balkonda sigara içiyorum.',
  'Sarıyer', 41.167, 29.05, 'SINGLE_ROOM', false, '{WIFI,WASHING_MACHINE,BALCONY,DESK}', '{GROUND_FLOOR_ROOM}',
  4500, false, 800, 4500, 'OUTSIDE', false,
  2, 3, 2, 3, 3, 3,
  4, '{GROCERY_SHOPPING,ERRANDS}', '2027-01-05', 3, 10,
  '{GUESTS_WEEKENDS_ONLY,NO_SHOES_INDOORS}', '{}');
