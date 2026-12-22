"""Append a new non-overlapping statement to the local finance journal."""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
from zoneinfo import ZoneInfo

DAY = dt.timedelta(days=1)
FIELDS = {'wb','oz','sales','fees','delivery','refunds','storage','packing','transport','extra','adjustment'}


def append(book, period, made):
    if book['format'] != 'ecovelle-ledger-1' or period['currency']!='KZT' or period['version']!=1:
        raise ValueError('Неизвестный формат')
    if not period['weeks']:
        raise ValueError('Нет данных за период')
    reports = book['reports']
    first = period['weeks'][0]['start']
    cursor = dt.date.fromisoformat(first)
    if reports and cursor != dt.date.fromisoformat(reports[-1]['end']) + DAY:
        raise ValueError('Пересечение или разрыв. Продолжайте со следующего дня после последнего отчёта')
    for w in period['weeks']:
        end = dt.date.fromisoformat(w['end'])
        if w['start']!=str(cursor) or end<cursor or end>cursor+DAY*(6-cursor.weekday()) or end>=made:
            raise ValueError('Проверьте границы недели и дату формирования')
        if set(w) != FIELDS | {'start','end'} or any(type(w[k])!=int or abs(w[k])>10**12 or (w[k]<0 and k!='adjustment') for k in FIELDS):
            raise ValueError('Проверьте денежные поля')
        cursor=end+DAY
    reports.append({'id':first+'_'+str(end),'created':str(made),'start':first,'end':str(end),
                    'weeks':[dict(w,ads=0,other=0) for w in period['weeks']], 'payment':None})
    book['revision']+=1


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('journal', type=Path)
    cli.add_argument('period', type=Path)
    cli.add_argument('--create',action='store_true')
    args=cli.parse_args()
    path=args.journal
    if args.create and path.exists():
        raise FileExistsError('Журнал уже существует')
    original = None if args.create else path.read_bytes()
    book = {'format':'ecovelle-ledger-1','revision':0,'reports':[]} if args.create else json.loads(original)
    append(book,json.loads(args.period.read_text()),dt.datetime.now(ZoneInfo('Asia/Almaty')).date())
    tmp=path.with_suffix('.new')
    with tmp.open('x') as out:
        os.chmod(tmp,0o600)
        json.dump(book,out,ensure_ascii=False,indent=2)
    if original is not None:
        archive=path.parent/'Архив'
        archive.mkdir(exist_ok=True,mode=0o700)
        with (archive/('до-'+book['reports'][-1]['start']+'.bak')).open('xb') as out:
            os.chmod(out.name,0o600)
            out.write(original)
        if original!=path.read_bytes():
            raise ValueError('Журнал изменился, обновление остановлено')
    os.replace(tmp,path)
