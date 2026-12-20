package pk.hybridjobs.smsgateway

import android.app.*
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.telephony.SmsManager
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class SmsWorkerService:Service(){
 @Volatile private var running=false
 override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
  val id="hybrid_sms"
  if(android.os.Build.VERSION.SDK_INT>=26)getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(id,"SMS Gateway",NotificationManager.IMPORTANCE_LOW))
  val n=if(android.os.Build.VERSION.SDK_INT>=26)Notification.Builder(this,id) else Notification.Builder(this)
  startForeground(7,n.setContentTitle("SMS Gateway Active").setContentText("Connecting to your portal").setSmallIcon(android.R.drawable.sym_action_email).setOngoing(true).build())
  val prefs=getSharedPreferences("gateway",Context.MODE_PRIVATE)
  prefs.edit().putBoolean("service_enabled",true).putBoolean("worker_running",true).apply()
  if(!running){running=true;Thread{poll()}.start()}
  return START_STICKY
 }
 private fun api(path:String,method:String="GET",body:String?=null):String{
  val p=getSharedPreferences("gateway",Context.MODE_PRIVATE)
  val c=URL((p.getString("server","")?:"")+path).openConnection() as HttpURLConnection
  c.connectTimeout=12000;c.readTimeout=12000;c.requestMethod=method
  c.setRequestProperty("X-Device-Token",p.getString("token","")?:"")
  if(body!=null){c.doOutput=true;c.setRequestProperty("Content-Type","application/json");c.outputStream.use{it.write(body.toByteArray())}}
  val code=c.responseCode
  val stream=if(code in 200..299)c.inputStream else c.errorStream
  val response=stream.bufferedReader().use{it.readText()}
  if(code !in 200..299){
   if(code==401&&path.endsWith("/device/next")&&p.getBoolean("service_enabled",false))p.edit().putBoolean("device_auth_error",true).apply()
   throw IllegalStateException("Gateway HTTP $code: $response")
  }
  if(path.endsWith("/device/next")){
   val syncedAt=System.currentTimeMillis()
   p.edit().putLong("last_successful_poll_at",syncedAt)
    .putBoolean("worker_running",true).putBoolean("device_auth_error",false).apply()
   val notification=if(android.os.Build.VERSION.SDK_INT>=26)Notification.Builder(this,"hybrid_sms") else Notification.Builder(this)
   getSystemService(NotificationManager::class.java).notify(7,notification
    .setContentTitle("SMS Gateway Active")
    .setContentText("Connected • Last sync "+java.text.DateFormat.getTimeInstance().format(java.util.Date(syncedAt)))
    .setSmallIcon(android.R.drawable.sym_action_email).setOngoing(true).build())
  }
  return response
 }
 private fun poll(){while(running){try{
  val job=JSONObject(api("/api/android-sim-gateway/device/next")).optJSONObject("job")
  if(job==null){Thread.sleep(12000);continue}
  val id=job.getString("id")
  try{
   // Confirm the app received the job before invoking SmsManager.
   api("/api/android-sim-gateway/device/received","POST",JSONObject().put("jobId",id).toString())
   api("/api/android-sim-gateway/device/submission-started","POST",JSONObject().put("jobId",id).toString())
   val sms=if(android.os.Build.VERSION.SDK_INT>=31)getSystemService(SmsManager::class.java) else @Suppress("DEPRECATION") SmsManager.getDefault()
   val parts=sms.divideMessage(job.getString("message"))
   val sent=ArrayList<PendingIntent>()
   val delivered=ArrayList<PendingIntent>()
   for(index in parts.indices){
    val sentIntent=Intent(this,SmsReceiptReceiver::class.java).setAction("pk.hybridjobs.smsgateway.SMS_SENT").putExtra("jobId",id).putExtra("partIndex",index).putExtra("partCount",parts.size)
    val deliveryIntent=Intent(this,SmsReceiptReceiver::class.java).setAction("pk.hybridjobs.smsgateway.SMS_DELIVERED").putExtra("jobId",id).putExtra("partIndex",index).putExtra("partCount",parts.size)
    val flags=PendingIntent.FLAG_UPDATE_CURRENT or if(android.os.Build.VERSION.SDK_INT>=23)PendingIntent.FLAG_IMMUTABLE else 0
    sent.add(PendingIntent.getBroadcast(this,("s$id-$index").hashCode(),sentIntent,flags))
    delivered.add(PendingIntent.getBroadcast(this,("d$id-$index").hashCode(),deliveryIntent,flags))
   }
   // The handset's SMS_SENT PendingIntent reports the real submission result.
   // Do not mark the queue item sent just because SmsManager returned without throwing.
   sms.sendMultipartTextMessage(job.getString("to"),null,parts,sent,delivered)
  }catch(e:Exception){
   try{api("/api/android-sim-gateway/device/result","POST",JSONObject().put("jobId",id).put("success",false).put("error",e.message?:"SMS failed").toString())}catch(reportError:Exception){Log.e("HybridSms","Could not report SMS submission failure",reportError)}
  }
 }catch(e:Exception){Log.e("HybridSms","SMS worker poll failed",e);try{Thread.sleep(15000)}catch(_:Exception){}}}}
 override fun onTaskRemoved(rootIntent:Intent?){
  // Removing the app from Recents does not mean the administrator turned the gateway off.
  // The foreground service intentionally keeps running until the explicit TURN OFF action.
  super.onTaskRemoved(rootIntent)
 }
 override fun onDestroy(){
  running=false
  // Do not clear service_enabled here: Android may destroy and recreate a START_STICKY
  // service under memory pressure. Clearing this flag prevented the recreated service
  // from being represented as active and made the user manually turn it on again.
  getSharedPreferences("gateway",Context.MODE_PRIVATE).edit()
   .putBoolean("worker_running",false)
   .apply()
  super.onDestroy()
 }
 override fun onBind(intent:Intent?):IBinder?=null
}
