-- 008: every clinical user account (radiographer, nurse, supervisor, MR safety) gets a staff profile,
--      so it appears in the radiographer / nurse lists used for bookings, scanning and the duty rota.
SELECT set_config('app.user_name', 'System upgrade', true), set_config('app.source', 'Migration 008 (staff profiles for users)', true);

WITH missing AS (
  SELECT u.id AS user_id, u.username, u.full_name, u.email, r.name AS designation, gen_random_uuid() AS staff_id
    FROM users u JOIN roles r ON r.id = u.role_id
   WHERE u.staff_id IS NULL AND r.code IN ('RADIOGRAPHER','NURSE','SUPERVISOR','MR_SAFETY')
), created AS (
  INSERT INTO staff (id, hospital_id, staff_no, full_name, designation, email)
  SELECT m.staff_id, (SELECT id FROM hospitals WHERE is_active ORDER BY created_at LIMIT 1),
         CASE WHEN EXISTS (SELECT 1 FROM staff s WHERE s.staff_no = 'TBH-' || upper(m.username)) THEN 'TBH-' || upper(m.username) || '-' || left(m.staff_id::text, 4)
              ELSE 'TBH-' || upper(m.username) END,
         m.full_name, m.designation, m.email
    FROM missing m
  RETURNING id
)
UPDATE users u SET staff_id = m.staff_id, updated_at = now() FROM missing m WHERE u.id = m.user_id AND m.staff_id IN (SELECT id FROM created);
