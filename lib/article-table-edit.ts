import type { ArticleBlock } from "./article-blocks";
export type ArticleTable = Extract<ArticleBlock,{type:"table"}>;
/** Existing D1 contract: 12 columns, 100 body rows, 500 header/2000 body chars. */
export function pasteArticleTableCells(table: ArticleTable, rowIndex: number, columnIndex: number, text: string): ArticleTable | null {
  if (!text.includes("\t") && !/[\r\n]/.test(text)) return null;
  const cells = text.replace(/\r\n?/g,"\n").replace(/\n$/,"").split("\n").map(line=>line.split("\t"));
  if (rowIndex < -1 || columnIndex < 0 || columnIndex >= 12) return null;
  const width = Math.max(table.headers.length,columnIndex + Math.max(...cells.map(row=>row.length)));
  const height = Math.max(table.rows.length,rowIndex + cells.length);
  if (width > 12 || height > 100) return null;
  if (cells.some((row,i)=>row.some(cell=>cell.length > (rowIndex+i===-1?500:2000)))) return null;
  const headers = Array.from({length:width},(_,i)=>table.headers[i] ?? "");
  const rows = Array.from({length:height},(_,i)=>Array.from({length:width},(_,j)=>table.rows[i]?.[j] ?? ""));
  cells.forEach((row,i)=>row.forEach((cell,j)=>{
    if (rowIndex+i===-1) headers[columnIndex+j]=cell;
    else rows[rowIndex+i][columnIndex+j]=cell;
  }));
  return {...table,headers,rows};
}
function move<T>(items: T[],from:number,to:number): T[] {
  const result = [...items];
  if (from<0 || to<0 || from>=items.length || to>=items.length) return result;
  result.splice(to,0,result.splice(from,1)[0]);
  return result;
}
export function moveArticleTableRow(table: ArticleTable,from:number,to:number): ArticleTable {
  return {...table,rows:move(table.rows,from,to)};
}
export function moveArticleTableColumn(table: ArticleTable,from:number,to:number): ArticleTable {
  return {...table,headers:move(table.headers,from,to),rows:table.rows.map(row=>move(table.headers.map((_,i)=>row[i]??""),from,to))};
}
