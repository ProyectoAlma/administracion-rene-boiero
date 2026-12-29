CREATE TABLE comprobantes (
  nro integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  coleccion text NOT NULL,
  registro text NOT NULL,
  datos jsonb NOT NULL,
  autor text NOT NULL,
  emitido timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comprobantes_registro ON comprobantes (coleccion, registro, nro DESC);
