"""Generate a new local workbook on stdout. Only quantity JSON is accepted on stdin."""
import io
import json
import math
import re
import sys
import textwrap
from pathlib import Path

root = Path(__file__).resolve().parent
sys.path.insert(0, str(root / 'pydeps' if (root / 'pydeps').is_dir() else root.parent / '.verify' / 'pydeps'))
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, PatternFill, Font, Protection
from openpyxl.styles.differential import DifferentialStyle
from openpyxl.styles.numbers import NumberFormat
from openpyxl.formatting.rule import Rule
from openpyxl.worksheet.hyperlink import Hyperlink
from openpyxl.utils import get_column_letter, quote_sheetname

Q = '#,##0.##'
F = '$#,##0.00'
HEAD = 'Item #|Category|Description|Quantity|Unit|Unit Price|Extended Cost|Notes'
TRADE = 'Item #|Section|Item Description|Detail/Keynote #|Quantity|Unit|Source row'
INK, TEAL, SOFT = '163A38', '126858', 'E9F4F0'


def text(s):
    if (not isinstance(s, str) or len(s) > 32000 or
            re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f]|[$£€¥]\s*\d|\b(?:USD|EUR|GBP|CAD)\s*\d', s, re.I)):
        raise ValueError('Invalid text')
    return s


def literal(cell, value):
    cell.value = text(value)
    cell.data_type = 's'


def fill(color):
    return PatternFill('solid', fgColor=color)


def row(ws, r, values, header=False):
    for col, value in enumerate(values, 1):
        c = ws.cell(r, col)
        if isinstance(value, str):
            if value: literal(c, value)
        else:
            c.value = value
        c.alignment = Alignment(vertical='center', wrap_text=True)
        c.font = Font(name='Calibri', size=11, bold=header, color='FFFFFF' if header else INK)
        c.fill = fill(INK if header else SOFT if r % 2 else 'FFFFFF')
    ws.row_dimensions[r].height = 28 if header else 31


def link(cell, tab):
    cell.hyperlink = Hyperlink(ref=cell.coordinate, location=quote_sheetname(tab)+'!A1', display=str(cell.value))
    cell.font = Font(name='Calibri', bold=True, underline='single', color=TEAL)


def setup(ws, widths, header, end=None):
    ws.sheet_view.showGridLines = False
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.orientation = 'landscape'
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_title_rows = f'1:{header}'
    ws.freeze_panes = f'A{header+1}'
    ws.sheet_properties.tabColor = TEAL
    if end:
        ws.auto_filter.ref = f'A{header}:{get_column_letter(len(widths))}{end}'
    for i, width in enumerate(widths, 1):
        ws.column_dimensions[get_column_letter(i)].width = width
    ws.oddFooter.right.text = 'Fieldscale   |   &P / &N'


def hide_empty(ws, cell, condition):
    ws[cell].number_format = F
    style = DifferentialStyle(numFmt=NumberFormat(numFmtId=200, formatCode=';;;'))
    ws.conditional_formatting.add(cell, Rule(type='expression', formula=[condition], dxf=style))


def title(ws, value):
    ws.merge_cells('A1:G1')
    literal(ws['A1'], value)
    ws['A1'].fill = fill(INK)
    ws['A1'].font = Font(name='Calibri', size=16, bold=True, color='FFFFFF')
    ws.row_dimensions[1].height = 36


def tab_name(wb, name):
    stem = re.sub(r'[:\\/*?\[\]]', '-', name).strip(" '") or 'Trade'
    used = {x.casefold() for x in wb.sheetnames} | {'history'}
    n = 1
    while True:
        suffix = '' if n == 1 else f' ({n})'
        chosen = stem[:31-len(suffix)].rstrip(" '")+suffix
        if chosen.casefold() not in used:
            return chosen
        n += 1


def make(data):
    items, layout = data['items'], data['layout']
    if layout not in ('trade', 'boq') or not 1 <= len(items) <= 20000:
        raise ValueError()
    key = 'trade' if layout == 'trade' else 'division'
    groups = {}
    for i, item in enumerate(items, 1):
        if type(item['id']) is not int or item['id'] != i or item['scope'] not in ('base', 'alternate'):
            raise ValueError()
        q = item['quantity']
        if type(q) not in (int, float) or not math.isfinite(q) or not 0 < q <= 1e12:
            raise ValueError()
        for field in ('trade','division','section','description','unit','detail','sheet','revision',
                      'source','measurement','notes'):
            text(item[field])
        if not all(item[k].strip() for k in (key, 'unit', 'description', 'measurement')):
            raise ValueError()
        category = item[key]
        if len(category) > 200 or category != category.strip():
            raise ValueError()
        groups.setdefault(category, []).append(item)
    if len(groups)>240 or len({k.casefold() for k in groups}) != len(groups):
        raise ValueError()
    if layout == 'trade':
        groups = dict(sorted(groups.items(), key=lambda g:min(int(x.get('order') or 100000) for x in g[1])))
    else:
        groups = dict(sorted(groups.items()))
    wb = Workbook()
    wb.calculation.calcMode = 'auto'
    wb.calculation.fullCalcOnLoad = True
    wb.calculation.forceFullCalc = True
    wb.properties.creator = 'Fieldscale'
    summary = wb.active
    summary.title = 'Summary'
    master = wb.create_sheet('Takeoff')
    end = len(items)+1
    setup(master, [11,27,41,18,11,18,20,66], 1, end)
    row(master, 1, HEAD.split('|'), True)
    ordered = items if layout == 'trade' else sorted(items,key=lambda i:(i[key],i['section'],i['id']))
    for r,x in enumerate(ordered,2):
        notes = ' · '.join(v for v in (
            x['scope'].upper(), x['section'], x['notes'], 'Detail '+(x['detail'] or 'Not listed'),
            x['sheet'] or 'Not listed', 'Rev '+(x['revision'] or 'Not listed'), x['source'], x['measurement']) if v)
        row(master,r,[x['id'],x[key],x['description'],x['quantity'],x['unit'],None,None,notes])
        master.row_dimensions[r].height = min(405, 16*max(2,len(textwrap.wrap(notes,60)),len(textwrap.wrap(x['description'],37))))
        master[f'D{r}'].number_format = Q
        edit = master[f'F{r}']
        edit.number_format = F
        edit.fill = fill('FFF2BA')
        edit.protection = Protection(locked=False)
        master[f'G{r}'] = f'=IF(F{r}="","",D{r}*F{r})'
        master[f'G{r}'].number_format = F
    last=end+1
    row(master,last,['Summary','','','','','Total',None,None])
    link(master[f'A{last}'],'Summary')
    master[f'G{last}']=f'=SUM(G2:G{end})'
    hide_empty(master,f'G{last}',f'COUNT(F2:F{end})=0')
    master[f'H{last}']=f'=IF(COUNT(F2:F{end})=ROWS(F2:F{end}),"Complete","Incomplete")'
    title(summary, data['project'] or 'Quantity handoff')
    setup(summary,[10,34,15,16,18,22,20],5)
    row(summary,2,['','Package',data['package'],'Revision',data['revision'],'Issue date',data['issueDate']])
    row(summary,3,['','Open full Takeoff','','','Yellow cells only','',''])
    link(summary['B3'],'Takeoff')
    row(summary,5,'#|Category|Lines|With details|Inputs|Extended Cost|Status'.split('|'),True)
    ids='Takeoff!$A$2:$A$'+str(end)
    cats='Takeoff!$B$2:$B$'+str(end)
    for r,(category, group) in enumerate(groups.items(),6):
        row(summary,r,[r-5,category,len(group),sum(bool(x['detail']) for x in group),None,None,None])
        criterion=f'B{r}'
        if any(ch in category for ch in '~*?'):
            criterion=f'SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(B{r},"~","~~"),"*","~*"),"?","~?")'
        if category.startswith(('=','<','>')) or category[0].isdigit():
            criterion='"="&'+criterion
        summary[f'E{r}']=f'=SUMPRODUCT(--({cats}=B{r}),--ISNUMBER(Takeoff!$F$2:$F$@end))'.replace('@end',str(end))
        summary[f'F{r}']=f'=SUMIF({cats},{criterion},Takeoff!$G$2:$G$@end)'.replace('@end',str(end))
        hide_empty(summary,f'F{r}',f'E{r}=0')
        summary[f'G{r}']=f'=IF(E{r}=C{r},"Complete","Incomplete")'
        if layout!='trade':
            continue
        ws=wb.create_sheet(tab_name(wb,category))
        link(summary[f'B{r}'], ws.title)
        title(ws,category)
        row(ws,2,['Summary','','','Linked to Takeoff','','','Read only'])
        link(ws['A2'],'Summary')
        row(ws,3,TRADE.split('|'),True)
        setup(ws,[14,29,49,25,18,12,48],3,3+len(group))
        for n,x in enumerate(group,4):
            row(ws,n,[x['id'],x['section'] or 'Not listed',None,x['detail'] or 'Not listed',None,None,x['source'] or 'Not listed'])
            ws.row_dimensions[n].height=min(405,16*max(2,len(textwrap.wrap(x['description'],43)),len(textwrap.wrap(x['source'],43))))
            for target,source in [('C','C'),('E','D'),('F','E')]:
                cells='Takeoff!$'+source+'$2:$'+source+'$'+str(end)
                ws[f'{target}{n}']=(f'=IF(COUNTIF({ids},$A{n})<>1,"CHECK ID",'
                    f'INDEX({cells},MATCH($A{n},{ids},0)))')
            ws[f'E{n}'].number_format=Q
        ws.protection.sheet=True
        ws.protection.autoFilter=False
    summary.protection.sheet=True
    output=io.BytesIO()
    wb.save(output)
    result=output.getvalue()
    saved=load_workbook(io.BytesIO(result))
    if saved.sheetnames!=wb.sheetnames or saved['Takeoff'].auto_filter.ref!=f'A1:H{end}':
        raise ValueError()
    for r,x in enumerate(ordered,2):
        cells=saved['Takeoff'][r]
        if (cells[0].value!=x['id'] or cells[5].value is not None or cells[6].value!=f'=IF(F{r}="","",D{r}*F{r})'
            or cells[4].value!=x['unit'] or not math.isclose(cells[3].value,x['quantity'],rel_tol=1e-14,abs_tol=0)):
            raise ValueError()
    return result


if __name__ == '__main__':
    try:
        sys.stdout.buffer.write(make(json.loads(sys.stdin.buffer.read().decode('utf-8'))))
    except Exception:
        sys.stderr.write('Workbook validation failed. Check category names, references and quantities.\n')
        sys.exit(1)
