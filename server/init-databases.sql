-- init-databases.sql — ساخت certdb و shopdb با دادهٔ seed روی SQL Server واقعی
-- اجرا: docker exec -i <mssql-container> /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$SA_PASSWORD" -C -i /init-databases.sql
-- (این فایل همان داده‌های content/seeds است؛ انتظارهای مراحل از همین داده تولید می‌شوند)

IF DB_ID('certdb') IS NULL CREATE DATABASE certdb;
IF DB_ID('shopdb') IS NULL CREATE DATABASE shopdb;
GO
USE certdb;
GO
IF OBJECT_ID('Certificate') IS NOT NULL DROP TABLE Certificate;
IF OBJECT_ID('Person') IS NOT NULL DROP TABLE Person;
GO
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
GO
USE shopdb;
GO
IF OBJECT_ID('OrderDetails') IS NOT NULL DROP TABLE OrderDetails;
IF OBJECT_ID('Orders') IS NOT NULL DROP TABLE Orders;
IF OBJECT_ID('Employees') IS NOT NULL DROP TABLE Employees;
IF OBJECT_ID('Products') IS NOT NULL DROP TABLE Products;
IF OBJECT_ID('Customers') IS NOT NULL DROP TABLE Customers;
GO
CREATE TABLE Customers (
  CustomerID int IDENTITY(1,1) PRIMARY KEY,
  CompanyName nvarchar(50) NOT NULL,
  City nvarchar(50) NULL,
  Country nvarchar(50) NULL,
  ContactName nvarchar(50) NULL
);
CREATE TABLE Employees (
  EmployeeID int IDENTITY(1,1) PRIMARY KEY,
  FullName nvarchar(50) NOT NULL,
  ManagerID int NULL FOREIGN KEY REFERENCES Employees(EmployeeID)
);
CREATE TABLE Products (
  ProductID int IDENTITY(1,1) PRIMARY KEY,
  ProductName nvarchar(50) NOT NULL,
  Category nvarchar(30) NULL,
  UnitPrice decimal(10,2) NULL,
  UnitsInStock int NULL
);
CREATE TABLE Orders (
  OrderID int IDENTITY(1,1) PRIMARY KEY,
  CustomerID int NULL FOREIGN KEY REFERENCES Customers(CustomerID),
  EmployeeID int NULL FOREIGN KEY REFERENCES Employees(EmployeeID),
  OrderDate date NULL,
  ShipCity nvarchar(50) NULL
);
CREATE TABLE OrderDetails (
  OrderDetailID int IDENTITY(1,1) PRIMARY KEY,
  OrderID int NOT NULL FOREIGN KEY REFERENCES Orders(OrderID),
  ProductID int NOT NULL FOREIGN KEY REFERENCES Products(ProductID),
  Quantity int NOT NULL,
  UnitPrice decimal(10,2) NOT NULL,
  Discount decimal(3,2) NULL
);
INSERT INTO Customers (CompanyName, City, Country, ContactName) VALUES
  ('Alfreds Futterkiste', 'Berlin', 'Germany', 'Maria Anders'),
  ('Ana Trujillo', 'Mexico City', 'Mexico', 'Ana Trujillo'),
  ('Antonio Moreno', 'Mexico City', 'Mexico', 'Antonio Moreno'),
  ('Around the Horn', 'London', 'UK', 'Thomas Hardy'),
  ('Berglunds Snabbkop', 'Lulea', 'Sweden', 'Christina Berglund'),
  ('Blauer See Delikatessen', 'Mannheim', 'Germany', 'Hanna Moos'),
  ('Bolido Comidas', 'Madrid', 'Spain', 'Martin Sommer'),
  ('Bon app', 'Marseille', 'France', 'Laurence Lebihan');
INSERT INTO Employees (FullName, ManagerID) VALUES
  ('Nancy Davolio', NULL), ('Andrew Fuller', NULL), ('Janet Leverling', 1),
  ('Michael Suyama', 2), ('Robert King', 2), ('Anne Dodsworth', 1);
INSERT INTO Products (ProductName, Category, UnitPrice, UnitsInStock) VALUES
  ('Chai', 'Beverages', 18.00, 39),
  ('Chang', 'Beverages', 19.00, 17),
  ('Aniseed Syrup', 'Condiments', 10.00, 13),
  ('Chef Anton Cajun Seasoning', 'Condiments', 22.00, 53),
  ('Tofu', 'Produce', 23.25, 35),
  ('Ikura', 'Seafood', 31.00, 42),
  ('Pavlova', 'Confections', 17.45, 29),
  ('Teatime Chocolate Biscuits', 'Confections', 9.20, 0),
  ('Konbu', 'Seafood', 6.00, NULL);
INSERT INTO Orders (CustomerID, EmployeeID, OrderDate, ShipCity) VALUES
  (1, 1, '2024-01-15', 'Berlin'),
  (1, 2, '2024-02-20', 'Berlin'),
  (2, 1, '2024-03-05', 'Mexico City'),
  (4, 3, '2024-04-12', 'London'),
  (5, 5, '2025-01-10', 'Lulea'),
  (8, 1, '2025-02-14', 'Marseille'),
  (3, 2, '2025-05-30', 'Mexico City'),
  (6, 4, '2025-07-21', 'Mannheim'),
  (2, 6, '2025-08-08', 'Madrid'),
  (6, 1, '2025-09-19', 'Marseille'),
  (NULL, 1, '2025-10-01', NULL);
INSERT INTO OrderDetails (OrderID, ProductID, Quantity, UnitPrice, Discount) VALUES
  (1, 1, 12, 18.00, NULL), (1, 3, 6, 10.00, NULL),
  (2, 2, 10, 19.00, NULL), (2, 5, 5, 23.25, 0.10),
  (3, 1, 20, 18.00, 0.10), (3, 4, 4, 22.00, NULL),
  (4, 7, 15, 17.45, NULL), (5, 6, 8, 31.00, NULL),
  (5, 9, 10, 6.00, 0.15), (6, 8, 12, 9.20, NULL),
  (6, 1, 3, 18.00, NULL), (7, 4, 7, 22.00, NULL),
  (7, 2, 9, 19.00, NULL), (8, 5, 6, 23.25, NULL),
  (9, 3, 14, 10.00, 0.05), (9, 6, 2, 31.00, NULL),
  (9, 7, 11, 17.45, NULL), (10, 1, 30, 17.00, NULL);
GO
