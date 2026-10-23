# Seed/cleanup TEST_ data for iteration_68 delete-confirm UI checks (Admin Ravi).
import os, sys, json
from datetime import datetime, timezone
from pymongo import MongoClient
from dotenv import load_dotenv
load_dotenv('/app/backend/.env')
db = MongoClient(os.environ['MONGO_URL'])[os.environ['DB_NAME']]
A = '3ae13683-0cc5-44f7-bd6e-45fb36e642ac'
now = datetime.now(timezone.utc).isoformat()

def seed():
    base = {'adminId': A, 'createdAt': now, 'updatedAt': now}
    for i in (1, 2):
        db.vehicles.insert_one({**base, 'id': f't68veh{i}', 'number': f'TEST68V{i}', 'label': ''})
        db.materials.insert_one({**base, 'id': f't68mat{i}', 'name': f'TEST68 Mat{i}', 'unit': 'unit'})
    for i in (1, 2, 3, 4):
        db.drivers.insert_one({**base, 'id': f't68drv{i}', 'name': f'TEST68 Drv{i}', 'phone': '',
                               'driverType': 'salaried', 'monthlySalary': 1000, 'dailyRent': 0})
    for i in (1, 2, 3):
        db.customers.insert_one({**base, 'id': f't68cus{i}', 'name': f'TEST68 Cus{i}', 'phone': f'90000068{i:02d}',
                                 'address': '', 'openingBalance': 0, 'advanceBalance': 0,
                                 'followUp': False, 'followUpAt': None, 'followUpNote': ''})
    print('seeded')

def state():
    out = {}
    for c, f in (('vehicles', 'number'), ('materials', 'name'), ('drivers', 'name'), ('customers', 'name')):
        out[c] = [(d['id'], bool(d.get('deleted'))) for d in db[c].find({'adminId': A, 'id': {'$regex': '^t68'}})]
    out['expenses'] = [(d['id'], d.get('note'), bool(d.get('deleted'))) for d in db.expenses.find({'adminId': A, 'note': {'$regex': '^TEST68'}})]
    print(json.dumps(out))

def cleanup():
    for c in ('vehicles', 'materials', 'drivers', 'customers'):
        db[c].delete_many({'adminId': A, 'id': {'$regex': '^t68'}})
    db.expenses.delete_many({'adminId': A, 'note': {'$regex': '^TEST68'}})
    print('cleaned')

{'seed': seed, 'state': state, 'cleanup': cleanup}[sys.argv[1]]()
