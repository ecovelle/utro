"""Local only. Validate Kaspi KZT PDF totals and emit weekly marketplace aggregates."""
import argparse
import datetime as dt
import json
import re
from decimal import Decimal
from pathlib import Path

DAY = dt.timedelta(days=1)


def amount(s):
    value = Decimal(s.replace(' ', '').replace(',', '.') or '0') * 100
    if value != int(value) or value < 0:
        raise ValueError('Неожиданная сумма')
    return int(value)


def classify(name, reason, credit):
    name = name.upper()
    desc = ' '.join(reason.lower().split())
    if credit:
        if 'ИМВБКЗ' in name and 'за товар' in desc:
            return 'wb'
        if 'ОМКТТ' in name and 'оплата за тов' in desc:
            return 'oz'
        if 'KASPI BANK' in name and desc.startswith('продажи с kaspi.kz'):
            return 'sales'
    elif 'KASPI' in name:
        if 'kaspi доставка' in desc:
            return 'delivery'
        if 'по обработке данных' in desc or 'за услуги процессинга' in desc or 'по картам kaspi' in desc:
            return 'fees'
        if 'возврат' in desc and 'kaspi.kz' in desc:
            return 'refunds'
        if 'за ведение счета' in desc:
            return None
    if any(x in name for x in ('ИМВБКЗ', 'ОМКТТ', 'KASPI')):
        raise ValueError('Неизвестная операция площадки. Проверьте выписку')
    return None


def extract(path, start, end):
    import pdfplumber
    with pdfplumber.open(path) as pdf:
        header = pdf.pages[0].extract_text()
        period = re.search(r'Период:\s*(\d{2}\.\d{2}\.\d{4})\s*-\s*(\d{2}\.\d{2}\.\d{4})',header)
        if not period or 'Валюта счета: KZT' not in header:
            raise ValueError('Проверьте валюту и период')
        date = lambda d: dt.datetime.strptime(d,'%d.%m.%Y').date()
        if not date(period[1]) <= start <= end <= date(period[2]):
            raise ValueError('Выписка не покрывает весь период')
        rows = [r for p in pdf.pages for r in p.extract_table()]
    totals, counts = rows[-2:]
    if not totals[0].startswith('Итого обороты') or not counts[0].startswith('Итого операций'):
        raise ValueError('Нет контрольных сумм')
    rows = rows[2:-2]
    for i in (2,3):
        if sum(amount(r[i]) for r in rows) != amount(totals[i]) or sum(bool(r[i]) for r in rows) != int(counts[i]):
            raise ValueError('Не сошлись обороты или количество операций')
    weeks = []
    cursor = start
    while cursor <= end:
        last = min(cursor+DAY*(6-cursor.weekday()),end)
        weeks.append(dict(start=str(cursor),end=str(last),wb=0,oz=0,sales=0,fees=0,delivery=0,refunds=0))
        cursor = last+DAY
    seen = set()
    for doc,when,debit,credit,name,*_,reason in rows:
        key = (doc,when,debit,credit)
        if key in seen or bool(debit)==bool(credit):
            raise ValueError('Повтор или некорректная запись')
        seen.add(key)
        day = date(when.split()[0])
        if start <= day <= end:
            category = classify(name,reason,bool(credit))
            if category:
                week = next(w for w in weeks if w['start']<=str(day)<=w['end'])
                week[category] += amount(credit or debit)
    return weeks


def combine(weeks, ff):
    # Reconcile each category against the unpartitioned 353 statement.
    keys = ['storage','packing','transport','extra']
    if list(ff['weeks']) != [w['start']+'/'+w['end'] for w in weeks]:
        raise ValueError('Диапазоны 353 не совпадают с выпиской')
    for w, parts in zip(weeks, ff['weeks'].values()):
        if len(parts)!=5 or sum(parts[:4])!=parts[4] or any(type(x)!=int or x<0 for x in parts):
            raise ValueError('Сумма услуг 353 не совпадает')
        w.update(zip(keys, [a*100 for a in parts]))
        w['adjustment'] = 0
    if len(ff['total']) != 5 or sum(ff['total'][:4]) != ff['total'][4]:
        raise ValueError('Проверьте общий итог 353')
    for key,value in zip(keys,ff['total']):
        diff = value*100 - sum(w[key] for w in weeks)
        if diff and (key!='storage' or abs(diff)>100):
            raise ValueError('Не сошлись услуги 353')
        weeks[-1]['adjustment'] += diff
    return {'version':1, 'currency':'KZT', 'weeks':weeks}


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('pdf',type=Path)
    cli.add_argument('ff',type=Path)
    cli.add_argument('output',type=Path)
    args = cli.parse_args()
    ff = json.loads(args.ff.read_text())
    dates = list(ff['weeks'])
    report = combine(extract(args.pdf,dt.date.fromisoformat(dates[0][:10]),dt.date.fromisoformat(dates[-1][-10:])),ff)
    args.output.write_text(json.dumps(report,indent=2))
    args.output.chmod(0o600)
