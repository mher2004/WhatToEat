CREATE TABLE IF NOT EXISTS rotations (
  owner TEXT NOT NULL,
  preset TEXT NOT NULL,
  last_update INTEGER NOT NULL,
  turn INTEGER NOT NULL,
  PRIMARY KEY (owner, preset)
);
