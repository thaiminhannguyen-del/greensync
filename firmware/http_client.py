"""MicroPython HTTPS REST gateway. Secrets passed from device_secrets.py only."""
try:
    import ujson as json
except ImportError:
    import json
try:
    import urequests as requests
except ImportError:
    requests=None
try:
    from urllib.parse import quote
except ImportError:
    def quote(value,safe=''):
        return value.replace(' ','%20')

class HttpClient:
    def __init__(self,url,device_id,token):
        if not url.startswith("https://") or "REPLACE" in url or not token or token.startswith("REPLACE"):
            raise RuntimeError("Chưa cấu hình URL HTTPS / DEVICE_TOKEN")
        if requests is None:raise RuntimeError("Thiếu urequests trên MicroPython")
        self.url=url.rstrip('/')
        self.id=device_id
        self.auth={"Authorization":"Bearer "+token,"Content-Type":"application/json"}
    def _request(self,method,path,payload=None):
        resp=None
        try:
            opts={"headers":self.auth}
            if payload is not None:opts["data"]=json.dumps(payload)
            resp=requests.request(method,self.url+path,**opts)
            data=resp.json()
            if resp.status_code>=400:raise RuntimeError("HTTP %s: %s"%(resp.status_code,data.get('error','')))
            return data
        finally:
            if resp is not None:resp.close()
    def telemetry(self,payload):return self._request("POST","/api/bridge/device/telemetry",payload)
    def commands(self):
        return self._request("GET","/api/bridge/device/commands?deviceId="+quote(self.id))
    def ack(self,command_id,status,detail=""):
        return self._request("POST","/api/bridge/device/ack",
            {"deviceId":self.id,"id":command_id,"status":status,"detail":detail[:180]})
