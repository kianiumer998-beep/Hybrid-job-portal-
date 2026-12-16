package pk.hybridjobs.smsgateway

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.text.DateFormat
import java.util.Date

class MainActivity : Activity() {
 private lateinit var server:EditText
 private lateinit var code:EditText
 private lateinit var connectionStatus:TextView
 private lateinit var serviceStatus:TextView
 private lateinit var details:TextView
 private lateinit var pairButton:Button
 private lateinit var onButton:Button
 private lateinit var offButton:Button
 private val handler=Handler(Looper.getMainLooper())
 private val refreshState=object:Runnable{
  override fun run(){renderState();handler.postDelayed(this,3000)}
 }

 override fun onCreate(savedInstanceState:Bundle?){
  super.onCreate(savedInstanceState)
  val box=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(28,32,28,24)}
  box.addView(TextView(this).apply{text="Hybrid Job Portal — SMS Gateway";textSize=22f})
  connectionStatus=TextView(this).apply{textSize=20f}
  serviceStatus=TextView(this).apply{textSize=17f}
  details=TextView(this).apply{textSize=14f}
  server=EditText(this).apply{hint="Website API URL (HTTPS)"}
  code=EditText(this).apply{hint="8-character Admin pairing code"}
  pairButton=Button(this).apply{text="Pair this phone";setOnClickListener{pair()}}
  onButton=Button(this).apply{text="TURN ON";setOnClickListener{turnOn()}}
  offButton=Button(this).apply{text="TURN OFF";setOnClickListener{turnOff()}}
  box.addView(connectionStatus);box.addView(serviceStatus);box.addView(details)
  box.addView(server);box.addView(code);box.addView(pairButton);box.addView(onButton);box.addView(offButton)
  setContentView(ScrollView(this).apply{addView(box)})
  val prefs=getSharedPreferences("gateway",Context.MODE_PRIVATE)
  server.setText(prefs.getString("server","")?:"")
  renderState()
 }

 override fun onResume(){super.onResume();handler.removeCallbacks(refreshState);handler.post(refreshState)}
 override fun onPause(){handler.removeCallbacks(refreshState);super.onPause()}

 private fun renderState(){
  val prefs=getSharedPreferences("gateway",Context.MODE_PRIVATE)
  val token=prefs.getString("token","")?:""
  val enabled=prefs.getBoolean("service_enabled",false)
  val workerRunning=prefs.getBoolean("worker_running",false)
  val authError=prefs.getBoolean("device_auth_error",false)
  val lastPoll=prefs.getLong("last_successful_poll_at",0L)
  val connected=enabled&&workerRunning&&!authError&&lastPoll>0L&&(System.currentTimeMillis()-lastPoll)<=45000L
  connectionStatus.text=when{
   authError->"🔴 PAIRING REVOKED — PAIR AGAIN"
   connected->"🟢 CONNECTED"
   enabled->"🟠 WAITING FOR CONNECTION"
   else->"🔴 DISCONNECTED"
  }
  serviceStatus.text="SMS Service: "+(if(enabled)"ON" else "OFF")
  val lastSeen=if(lastPoll>0L)DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.MEDIUM).format(Date(lastPoll)) else "Not connected yet"
  val paired=token.length>=32
  details.text="Device pairing: "+(if(paired)"Saved" else "Not paired")+
   "\nBackground worker: "+(if(workerRunning)"Running" else "Stopped")+
   "\nLast successful server connection: $lastSeen"+
   if(authError)"\nThis phone was replaced by another paired device. Pair it again to use this phone." else if(enabled&&!connected)"\nConnection is not confirmed. Check internet and server URL." else ""
  pairButton.isEnabled=true
  pairButton.text=if(paired)"Pair / Replace this phone" else "Pair this phone"
  onButton.isEnabled=!enabled
  offButton.isEnabled=enabled
 }

 private fun pair(){
  val base=server.text.toString().trim().trimEnd('/')
  val pin=code.text.toString().trim().uppercase()
  if(!base.startsWith("https://")||pin.length!=8){connectionStatus.text="HTTPS URL and 8-character code required.";return}
  Thread{
   try{
    val c=java.net.URL("$base/api/android-sim-gateway/device/pair").openConnection() as java.net.HttpURLConnection
    c.connectTimeout=12000;c.readTimeout=12000;c.requestMethod="POST";c.doOutput=true
    c.setRequestProperty("Content-Type","application/json")
    c.outputStream.use{it.write("""{"pairingCode":"$pin","deviceName":"Android SIM Gateway (ON-OFF)"}""".toByteArray())}
    val response=c.inputStream.bufferedReader().use{it.readText()}
    val token=org.json.JSONObject(response).getString("deviceToken")
    runOnUiThread{
     stopService(Intent(this,SmsWorkerService::class.java))
     getSharedPreferences("gateway",MODE_PRIVATE).edit().putBoolean("service_enabled",false).putBoolean("worker_running",false).putBoolean("device_auth_error",false).apply()
    }
    getSharedPreferences("gateway",MODE_PRIVATE).edit()
     .putString("server",base).putString("token",token)
     .putBoolean("service_enabled",false).putBoolean("worker_running",false)
     .putBoolean("device_auth_error",false).putLong("last_successful_poll_at",0L).apply()
    runOnUiThread{code.setText("");renderState();connectionStatus.text="🟢 PAIRED — press TURN ON to connect."}
   }catch(e:Exception){runOnUiThread{connectionStatus.text="Pairing failed: "+(e.message?:"Unknown error")}}
  }.start()
 }

 private fun turnOn(){
  val prefs=getSharedPreferences("gateway",Context.MODE_PRIVATE)
  val base=server.text.toString().trim().trimEnd('/')
  val token=prefs.getString("token","")?:""
  if(!base.startsWith("https://")||token.length<32){
   connectionStatus.text="Not paired. Pair this phone first."
   return
  }
  prefs.edit().putString("server",base).apply()
  if(checkSelfPermission(Manifest.permission.SEND_SMS)!=PackageManager.PERMISSION_GRANTED){
   requestPermissions(arrayOf(Manifest.permission.SEND_SMS),41)
   return
  }
  startGatewayService()
 }

 private fun startGatewayService(){
  val prefs=getSharedPreferences("gateway",Context.MODE_PRIVATE)
  prefs.edit().putBoolean("service_enabled",true).putBoolean("worker_running",false)
   .putBoolean("device_auth_error",false).putLong("last_successful_poll_at",0L).apply()
  try{
   startForegroundService(Intent(this,SmsWorkerService::class.java))
   renderState()
  }catch(e:Exception){
   prefs.edit().putBoolean("service_enabled",false).putBoolean("worker_running",false).apply()
   connectionStatus.text="Could not start service: "+(e.message?:"Check Android permissions")
   renderState()
  }
 }

 private fun turnOff(){
  stopService(Intent(this,SmsWorkerService::class.java))
  getSharedPreferences("gateway",Context.MODE_PRIVATE).edit()
   .putBoolean("service_enabled",false).putBoolean("worker_running",false)
   .putLong("last_successful_poll_at",0L).apply()
  renderState()
  connectionStatus.text="🔴 DISCONNECTED — pairing is saved. Press TURN ON to reconnect."
 }

 override fun onRequestPermissionsResult(r:Int,p:Array<out String>,g:IntArray){
  super.onRequestPermissionsResult(r,p,g)
  if(r==41&&g.firstOrNull()==PackageManager.PERMISSION_GRANTED)startGatewayService()
  else connectionStatus.text="SMS permission is required to turn the gateway ON."
 }
}
