-- 009: new "Radiology Manager" role (departmental management, no clinical record editing).
-- Only adds the role to an existing database; a brand-new database gets it from the seed script.
INSERT INTO roles (code, name, description)
SELECT 'RADIOLOGY_MANAGER', 'Radiology Manager', 'Departmental management: dashboards, reports, staffing, incidents, quality and documents. No clinical record editing.'
 WHERE EXISTS (SELECT 1 FROM roles)
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN (VALUES
  ('dashboard.executive'),
  ('dashboard.command'),
  ('analytics.view'),
  ('reports.export'),
  ('appointments.view'),
  ('appointments.audit'),
  ('feedback.view'),
  ('feedback.share'),
  ('forms.view'),
  ('forms.manage'),
  ('staff.view'),
  ('staff.manage'),
  ('roster.manage'),
  ('leave.approve'),
  ('incidents.report'),
  ('incidents.view'),
  ('incidents.manage'),
  ('qc.view'),
  ('maintenance.view'),
  ('cleaning.view'),
  ('protocols.view'),
  ('contrast.view'),
  ('pacs.view'),
  ('admin.audit')
) AS p(code)
 WHERE r.code = 'RADIOLOGY_MANAGER'
ON CONFLICT DO NOTHING;
