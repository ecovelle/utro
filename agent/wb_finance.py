"""Daily WB settlements for comparison only. Never substitute them for bank credits."""
import datetime as dt
from decimal import Decimal

URL = 'https://finance-api.wildberries.ru/api/finance/v1/sales-reports/list'


def settlements(req, token, today):
    start = today - dt.timedelta(days=90)
    data = req(URL, method='POST', headers={'Authorization':token,'Content-Type':'application/json'},
               body={'dateFrom':str(start),'dateTo':str(today-dt.timedelta(days=1)),
                     'limit':1000,'offset':0,'period':'daily'},timeout=30,tries=1)
    if not isinstance(data,list) or not data or len(data)>=1000:
        raise ValueError('WB settlement response incomplete')
    days, seen = {},set()
    for row in data:
        ident=str(row['reportId'])
        day=dt.date.fromisoformat(row['dateFrom'])
        if not ident.isdigit() or ident in seen or row['dateTo']!=str(day) or not start<=day<today:
            raise ValueError('Unexpected WB settlement ID or date')
        seen.add(ident)
        if row['currency']!='KZT':
            raise ValueError('WB settlement currency not KZT')
        value=Decimal(str(row['bankPaymentSum']))*100
        if not value.is_finite() or value!=int(value):
            raise ValueError('Unexpected WB settlement amount')
        days[str(day)]=days.get(str(day),0)+int(value)
    return days
