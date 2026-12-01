// ExcelJS'ning polifillsiz brauzer to'plami (zamonaviy brauzerlar uchun).
// Standart 'exceljs' brauzer kirishi core-js + regenerator'ni ham olib keladi.
declare module 'exceljs/dist/exceljs.bare.min.js' {
  import * as ExcelJS from 'exceljs';
  export = ExcelJS;
}
