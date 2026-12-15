package pk.hybridjobs.smsgateway

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.app.Activity
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class SmsReceiptReceiver:BroadcastReceiver(){
 override fun onReceive(context:Context,intent:Intent){
  val callbackResultCode=resultCode
  val pendingResult=goAsync()
  Thread{
   try{
    val jobId=intent.getStringExtra("jobId")?:return@Thread
    val action=intent.action?:return@Thread
    val resultCodeValue=callbackResultCode
    val isSubmission=action=="pk.hybridjobs.smsgateway.SMS_SENT"
    val endpoint=if(isSubmission)"/api/android-sim-gateway/device/submission" else "/api/android-sim-gateway/device/delivery"
    val prefs=context.getSharedPreferences("gateway",Context.MODE_PRIVATE)
    val base=prefs.getString("server","")?:return@Thread
    val token=prefs.getString("token","")?:return@Thread
    val body=if(isSubmission){
     JSONObject().put("jobId",jobId).put("success",resultCodeValue==Activity.RESULT_OK).put("partIndex",intent.getIntExtra("partIndex",0)).put("partCount",intent.getIntExtra("partCount",1)).put("error","Android SMS submission resultCode=$resultCodeValue").toString()
    }else{
     val kind=when(action){
      "pk.hybridjobs.smsgateway.SMS_DELIVERED"->if(resultCodeValue==Activity.RESULT_OK)"delivered" else "delivery_failed"
      else->return@Thread
     }
     JSONObject().put("jobId",jobId).put("kind",kind).put("partIndex",intent.getIntExtra("partIndex",0)).put("partCount",intent.getIntExtra("partCount",1)).put("error","Android SMS resultCode=$resultCodeValue").toString()
    }
    var lastError:Exception?=null
    for(attempt in 0..2){
     try{
      val connection=URL(base+endpoint).openConnection() as HttpURLConnection
      connection.connectTimeout=10000;connection.readTimeout=10000;connection.requestMethod="POST"
      connection.setRequestProperty("X-Device-Token",token);connection.setRequestProperty("Content-Type","application/json");connection.doOutput=true
      connection.outputStream.use{it.write(body.toByteArray())}
      if(connection.responseCode in 200..299){connection.inputStream.close();lastError=null;break}
      val message=(connection.errorStream?:connection.inputStream).bufferedReader().use{it.readText()}
      throw IllegalStateException("Receipt rejected: ${connection.responseCode} $message")
     }catch(e:Exception){lastError=e;if(attempt<2)Thread.sleep(1500L*(attempt+1))}
    }
    if(lastError!=null)Log.e("HybridSms","Could not report carrier receipt",lastError)
   }catch(e:Exception){Log.e("HybridSms","Receipt callback failed",e)}
   finally{pendingResult.finish()}
  }.start()
 }
}
