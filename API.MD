HOST			:	http://arslan/
API ENDPOINTS	:	"http://<host>/api/ai-query/dynamic", "http://<host>/api/ai-query/model-schema/",	"http://<host>/api/ai-query/models/"
Usage
The token can go in the header or in the query string.
All models
bash
curl -H "Authorization: Bearer 123api" http://<host>/api/model-schema/
# or
curl "http://<host>/api/model-schema/?token=123api"
One model, by class name or by app_label.ClassName:
bash
curl -H "Authorization: Bearer 123api" "http://<host>/api/model-schema/?model=UretimPartiAnaliz"
Example response
json
{
  "data": {
    "model": "UretimPartiAnaliz",
    "app_label": "ArslanTakipApp",
    "db": "dies",
    "db_table": "View095_UretimPartiAnaliz",
    "managed": false,
    "fields": [
      {"name": "id", "type": "AutoField", "column": "id", "null": false, "primary_key": true},
      {"name": "StokKodu", "type": "CharField", "column": "StokKodu", "null": true, "primary_key": false, "max_length": 250},
      {"name": "Fe", "type": "FloatField", "column": "Fe", "null": true, "primary_key": false}
    ]
  }
}
Without ?model=, data is a list of these objects. An unknown model returns a 400 error. Any method other than GET returns 405.

 
