package pk.hybridjobs.smsgateway
import android.app.*
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.PowerManager
import android.telephony.SmsManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
class SmsWorkerService:Service(){
 @Volatile private var running=false
 private var wakeLock:PowerManager.WakeLock?=null
 override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
  val id="hybrid_sms";if(android.os.Build.VERSION.SDK_INT>=26)getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(id,"SMS Gateway",NotificationManager.IMPORTANCE_LOW))
  val n=if(android.os.Build.VERSION.SDK_INT>=26)Notification.Builder(this,id) else Notification.Builder(this)
  startForeground(7,n.setContentTitle("Hybrid SMS Gateway").setContentText("Connected to your portal").setSmallIcon(android.R.drawable.sym_action_email).build())
  if(wakeLock==null){wakeLock=(getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,\"HybridSmsGateway:Worker\").apply{setReferenceCounted(false)}}
  if(wakeLock?.isHeld!=true)wakeLock?.acquire()
  if(!running){running=true;Thread{poll()}.start()};return START_STICKY
 }
 private fun api(path:String,method:String="GET",body:String?=null):String{val p=getSharedPreferences("gateway",Context.MODE_PRIVATE);val c=URL((p.getString("server","")?:"")+path).openConnection() as HttpURLConnection;c.connectTimeout=12000;c.readTimeout=12000;c.requestMethod=method;c.setRequestProperty("X-Device-Token",p.getString("token","")?:"");if(body!=null){c.doOutput=true;c.setRequestProperty("Content-Type","application/json");c.outputStream.use{it.write(body.toByteArray())}};return (if(c.responseCode in 200..299)c.inputStream else c.errorStream).bufferedReader().use{it.readText()}}
 private fun poll(){while(running){try{val job=JSONObject(api("/api/android-sim-gateway/device/next")).optJSONObject("job");if(job==null){Thread.sleep(12000);continue};val id=job.getString("id");try{val sms=if(android.os.Build.VERSION.SDK_INT>=31)getSystemService(SmsManager::class.java) else @Suppress("DEPRECATION") SmsManager.getDefault();sms.sendMultipartTextMessage(job.getString("to"),null,sms.divideMessage(job.getString("message")),null,null);api("/api/android-sim-gateway/device/result","POST",JSONObject().put("jobId",id).put("success",true).toString())}catch(e:Exception){api("/api/android-sim-gateway/device/result","POST",JSONObject().put("jobId",id).put("success",false).put("error",e.message?:"SMS failed").toString())}}catch(_:Exception){try{Thread.sleep(15000)}catch(_:Exception){}}}}
 override fun onDestroy(){running=false;try{if(wakeLock?.isHeld==true)wakeLock?.release()}catch(_:Exception){};wakeLock=null;super.onDestroy()}
 override fun onBind(intent:Intent?):IBinder?=null
}
