-- ============================================================================
-- ORGANO CONECTA — Liberar upload de vídeos (mp4, webm, ogg, mov) até 50MB
-- no bucket público organo-media (usado em Tutoriais, Produtos e Banners).
-- ============================================================================

UPDATE storage.buckets
SET
  file_size_limit = 52428800,
  allowed_mime_types = ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/quicktime'
  ]
WHERE id = 'organo-media';
