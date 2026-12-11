-- shopdb: نسخهٔ کوچک Northwind برای GROUP BY / HAVING / JOIN سه‌جدوله / تجمیع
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
  ('Nancy Davolio', NULL),
  ('Andrew Fuller', NULL),
  ('Janet Leverling', 1),
  ('Michael Suyama', 2),
  ('Robert King', 2),
  ('Anne Dodsworth', 1);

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
  (NULL, 1, '2025-10-01', NULL);  -- سفارش مهمان بدون مشتری: برای RIGHT/FULL JOIN

INSERT INTO OrderDetails (OrderID, ProductID, Quantity, UnitPrice, Discount) VALUES
  (1, 1, 12, 18.00, NULL),
  (1, 3, 6, 10.00, NULL),
  (2, 2, 10, 19.00, NULL),
  (2, 5, 5, 23.25, 0.10),
  (3, 1, 20, 18.00, 0.10),
  (3, 4, 4, 22.00, NULL),
  (4, 7, 15, 17.45, NULL),
  (5, 6, 8, 31.00, NULL),
  (5, 9, 10, 6.00, 0.15),
  (6, 8, 12, 9.20, NULL),
  (6, 1, 3, 18.00, NULL),
  (7, 4, 7, 22.00, NULL),
  (7, 2, 9, 19.00, NULL),
  (8, 5, 6, 23.25, NULL),
  (9, 3, 14, 10.00, 0.05),
  (9, 6, 2, 31.00, NULL),
  (9, 7, 11, 17.45, NULL),
  (10, 1, 30, 17.00, NULL);
