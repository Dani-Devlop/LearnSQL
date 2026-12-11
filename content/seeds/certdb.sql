-- certdb: افراد و گواهی‌ها (seed قطعی — همهٔ انتظارها از همین داده تولید می‌شود)
CREATE TABLE Person (
  PersonID int IDENTITY(1,1) PRIMARY KEY,
  FullName nvarchar(50) NOT NULL,
  City nvarchar(50) NULL,
  Age int NULL
);

CREATE TABLE Certificate (
  CertID int IDENTITY(1,1) PRIMARY KEY,
  PersonID int NOT NULL FOREIGN KEY REFERENCES Person(PersonID),
  [Date] date NOT NULL,
  Score decimal(5,2) NULL
);

INSERT INTO Person (FullName, City, Age) VALUES
  ('Ali Rezaei', 'Tehran', 34),
  ('Mariam Ahmadi', 'Isfahan', 28),
  ('Reza Karimi', NULL, 41),
  ('Sara Mousavi', 'Tehran', 37),
  ('Hassan Ghasemi', 'Tabriz', 37),
  ('Negar Tavakoli', NULL, 30);

INSERT INTO Certificate (PersonID, [Date], Score) VALUES
  (1, '2024-03-15', 18.50),
  (1, '2030-09-01', 19.00),
  (2, '2025-01-10', 16.20),
  (4, '2030-06-20', 17.75),
  (6, '2024-11-05', NULL);
