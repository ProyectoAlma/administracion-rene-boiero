CREATE TABLE solicitudes (
  email text PRIMARY KEY,
  estado text NOT NULL DEFAULT 'pide',
  creado timestamptz NOT NULL DEFAULT now()
);
