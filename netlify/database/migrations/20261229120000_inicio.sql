CREATE TABLE registros (
  coleccion text NOT NULL,
  id text NOT NULL,
  datos jsonb NOT NULL,
  rev integer NOT NULL DEFAULT 1,
  autor text NOT NULL,
  actualizado timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (coleccion, id)
);
CREATE TABLE accesos (
  email text PRIMARY KEY CHECK (email = lower(email)),
  rol text NOT NULL CHECK (rol IN ('admin', 'equipo')),
  autor text NOT NULL,
  creado timestamptz NOT NULL DEFAULT now()
);
