import numpy as np

from src.api.schemas import TransactionInput
from src.api.service import FraudPredictionService

transaction = TransactionInput(
    Time=10000,
    Amount=149.62,
    V1=-1.359807,
    V2=-0.072781,
    V3=2.536347,
    V4=1.378155,
    V5=-0.338321,
    V6=0.462388,
    V7=0.239599,
    V8=0.098698,
    V9=0.363787,
    V10=0.090794,
    V11=-0.5516,
    V12=-0.617801,
    V13=-0.99139,
    V14=-0.311169,
    V15=1.468177,
    V16=-0.470401,
    V17=0.207971,
    V18=0.025791,
    V19=0.403993,
    V20=0.251412,
    V21=-0.018307,
    V22=0.277838,
    V23=-0.110474,
    V24=0.066928,
    V25=0.128539,
    V26=-0.189115,
    V27=0.133558,
    V28=-0.021053,
)

service = FraudPredictionService()

X = service.prepare_transaction(transaction)

direct_probability = float(service.model.predict_proba(X)[0, 1])

api_result = service.predict(transaction)

print("Direct model probability:", direct_probability)
print("API probability:", api_result["fraud_probability"])
print(
    "Probability matches:",
    np.isclose(direct_probability, api_result["fraud_probability"]),
)
print("API result:", api_result)
