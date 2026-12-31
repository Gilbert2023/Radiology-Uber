-- 010: clearer age alert on the MRI Contrast & Drug Administration Record.
-- Only changes the form if the original sentence is still there (keeps any edits made in the app).
UPDATE mri_forms
   SET body = replace(body,
         '> Alert the radiographer if the patient is 75 years or older.',
         '> Patient aged 75 or older: check a recent eGFR (within the last 3 months) before giving gadolinium contrast. If eGFR is below 30 mL/min/1.73m², refer to a radiologist before contrast is given.'),
       version = '1.1', updated_at = now()
 WHERE category = 'CONTRAST'
   AND position('> Alert the radiographer if the patient is 75 years or older.' in body) > 0;
