import datetime as dt
import json
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from ledger import append, FIELDS
from statement import classify, combine

class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.book={'format':'ecovelle-ledger-1','reports':[],'revision':0}
        self.p={'version':1,'currency':'KZT','weeks':[dict({k:0 for k in FIELDS},start='2026-11-22',end='2026-11-22')]}
        self.day=dt.date(2026,12,22)

    def test_gap_duplicate_and_paid(self):
        append(self.book,self.p,self.day)
        self.book['reports'][0]['payment']={'at':'earlier'}
        before=json.dumps(self.book['reports'][0])
        for d in ['2026-11-22','2026-11-24']:
            self.p['weeks'][0].update(start=d,end=d)
            with self.assertRaises(ValueError):append(self.book,self.p,self.day)
        self.p['weeks'][0].update(start='2026-11-23',end='2026-11-29')
        append(self.book,self.p,self.day)
        self.assertEqual(json.dumps(self.book['reports'][0]),before)
        self.assertIsNone(self.book['reports'][1]['payment'])

    def test_353_reconciliation(self):
        f={'weeks':{'2026-11-22/2026-11-22':[10,2,3,0,15]},'total':[11,2,3,0,16]}
        self.assertEqual(combine(self.p['weeks'],f)['weeks'][0]['adjustment'],100)
        f['total']=[14,2,3,0,19]
        with self.assertRaises(ValueError):combine(self.p['weeks'],f)

    def test_classification(self):
        self.assertEqual(classify('ТОО ИМВБКЗ','Оплата за товар',True),'wb')
        self.assertEqual(classify('ТОО ОМКТТ','Оплата за тов.',True),'oz')
        self.assertEqual(classify('ТОО Kaspi Магазин','Обработка данных Kaspi Доставка',False),'delivery')
        self.assertIsNone(classify('Другой магазин','Оплата за товар',True))
        with self.assertRaises(ValueError):classify('Kaspi Pay','Новая услуга',False)

    def test_wb_daily_reports(self):
        sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'agent'))
        from wb_finance import settlements
        row={'reportId':1,'dateFrom':'2026-12-21','dateTo':'2026-12-21','currency':'KZT','bankPaymentSum':'100.21'}
        rows=[row,dict(row,reportId=2,bankPaymentSum='-3.01')]
        def fetch(*args,**kwargs):
            self.assertEqual(kwargs['body']['period'],'daily')
            return rows
        self.assertEqual(settlements(fetch,'',self.day),{'2026-12-21':9720})
        rows[1]['currency']='RUB'
        with self.assertRaises(ValueError):settlements(fetch,'',self.day)
        rows[1]=row
        with self.assertRaises(ValueError):settlements(fetch,'',self.day)
