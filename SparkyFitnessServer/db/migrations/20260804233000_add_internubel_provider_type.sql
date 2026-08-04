BEGIN;

INSERT INTO public.external_provider_types (
  id,
  display_name,
  description,
  categories,
  required_fields,
  field_labels,
  supports_barcode,
  is_strictly_private
)
VALUES (
  'internubel',
  'Internubel',
  'Belgian food composition database exposed through a private Internubel API.',
  ARRAY['food'],
  ARRAY['base_url', 'app_key'],
  '{
    "base_url": "Internubel API URL",
    "app_key": "Internubel API key"
  }'::jsonb,
  FALSE,
  TRUE
)
ON CONFLICT (id) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  description = EXCLUDED.description,
  categories = EXCLUDED.categories,
  required_fields = EXCLUDED.required_fields,
  field_labels = EXCLUDED.field_labels,
  supports_barcode = EXCLUDED.supports_barcode,
  is_strictly_private = EXCLUDED.is_strictly_private;

COMMIT;