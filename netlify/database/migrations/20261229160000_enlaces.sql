CREATE TABLE enlaces (
  nombre text PRIMARY KEY,
  hash text NOT NULL,
  autor text NOT NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
