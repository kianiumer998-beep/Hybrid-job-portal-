package pk.hybridjobs.smsgateway
import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.widget.*
class MainActivity : Activity() {
 private lateinit var server:EditText; private lateinit var code:EditText; private lateinit var status:TextView
 override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
  val box=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(28,36,28,24)}
  box.addView(TextView(this).apply{text="Hybrid Job Portal — SMS Gateway";textSize=22f})
  server=EditText(this).apply{hint="Website API URL (HTTPS)"};code=EditText(this).apply{hint="8-character Admin pairing code"}
  status=TextView(this).apply{text="Enter your website URL and generate a pairing code from Admin."}
  box.addView(server);box.addView(code)
  box.addView(Button(this).apply{text="Pair this phone";setOnClickListener{pair()}})
  box.addView(Button(this).apply{text="Start SMS service";setOnClickListener{permission()}})
  box.addView(status);setContentView(ScrollView(this).apply{addView(box)})
 }
 private fun pair(){val base=server.text.toString().trim().trimEnd('/');val pin=code.text.toString().trim().uppercase()
  if(!base.startsWith("https://")||pin.length!=8){status.text="HTTPS URL and 8-character code required.";return}
  Thread{try{val c=java.net.URL("$base/api/android-sim-gateway/device/pair").openConnection() as java.net.HttpURLConnection;c.requestMethod="POST";c.doOutput=true;c.setRequestProperty("Content-Type","application/json");c.outputStream.use{it.write("""{"pairingCode":"$pin","deviceName":"Android SIM (callback v1.1.1)"}""".toByteArray())};val response=c.inputStream.bufferedReader().readText();val token=org.json.JSONObject(response).getString("deviceToken");getSharedPreferences("gateway",MODE_PRIVATE).edit().putString("server",base).putString("token",token).apply();runOnUiThread{status.text="Phone paired. Grant SMS permission to activate."}}catch(e:Exception){runOnUiThread{status.text="Pairing failed: "+e.message}}}.start()
 }
 private fun permission(){if(checkSelfPermission(Manifest.permission.SEND_SMS)!=PackageManager.PERMISSION_GRANTED){requestPermissions(arrayOf(Manifest.permission.SEND_SMS),41);return};startForegroundService(Intent(this,SmsWorkerService::class.java));status.text="SMS worker started. Keep phone charged and online."}
 override fun onRequestPermissionsResult(r:Int,p:Array<out String>,g:IntArray){super.onRequestPermissionsResult(r,p,g);if(r==41&&g.firstOrNull()==PackageManager.PERMISSION_GRANTED)permission()else status.text="SMS permission is required."}
}
