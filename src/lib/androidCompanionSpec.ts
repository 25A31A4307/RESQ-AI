export const ANDROID_KOTLIN_FILES = [
  {
    filename: 'ResqBleMeshService.kt',
    purpose: 'Background BLE GATT Advertiser & Scanner for Store-and-Forward Emergency Packets',
    code: `package ai.resq.companion.mesh

import android.bluetooth.BluetoothAdapter
import android.bluetooth.le.*
import android.content.Context
import android.os.ParcelUuid
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

class ResqBleMeshService(private val context: Context) {
    companion object {
        val RESQ_SERVICE_UUID: UUID = UUID.fromString("0000FD6F-0000-1000-8000-00805F9B34FB")
        const val MAX_RELAY_HOPS = 5
    }

    private val seenIncidentIds = ConcurrentHashMap.newKeySet<String>()
    private val adapter: BluetoothAdapter? = BluetoothAdapter.getDefaultAdapter()

    fun shouldForwardPacket(incidentId: String, hopCount: Int, expiryEpochMs: Long): Boolean {
        if (System.currentTimeMillis() > expiryEpochMs) return false
        if (hopCount >= MAX_RELAY_HOPS) return false
        return seenIncidentIds.add(incidentId) // Deduplication guard
    }

    fun startEmergencyBeacon(incidentId: String, encryptedChunk: ByteArray) {
        val advertiser = adapter?.bluetoothLeAdvertiser ?: return
        val settings = AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.TX_POWER_HIGH)
            .setConnectable(true)
            .build()
        val data = AdvertiseData.Builder()
            .addServiceUuid(ParcelUuid(RESQ_SERVICE_UUID))
            .addServiceData(ParcelUuid(RESQ_SERVICE_UUID), encryptedChunk.take(20).toByteArray())
            .build()
        advertiser.startAdvertising(settings, data, object : AdvertiseCallback() {})
    }
}`,
  },
  {
    filename: 'ResqWifiDirectManager.kt',
    purpose: 'Wi-Fi Direct (P2P) High-Bandwidth Photo & Voice Emergency Packet Transfer',
    code: `package ai.resq.companion.wifidirect

import android.content.Context
import android.net.wifi.p2p.WifiP2pConfig
import android.net.wifi.p2p.WifiP2pManager
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket

class ResqWifiDirectManager(private val context: Context) {
    private val manager = context.getSystemService(Context.WIFI_P2P_SERVICE) as WifiP2pManager
    private val channel = manager.initialize(context, context.mainLooper, null)

    fun discoverNearbyResqPeers() {
        manager.discoverPeers(channel, object : WifiP2pManager.ActionListener {
            override fun onSuccess() { /* Broadcast peers to PWA WebView bridge */ }
            override fun onFailure(reason: Int) { /* Retry with exponential backoff */ }
        })
    }

    fun sendEncryptedPacketSocket(hostAddress: String, packetJsonBytes: ByteArray) {
        Socket().use { socket ->
            socket.connect(InetSocketAddress(hostAddress, 8988), 5000)
            val out: OutputStream = socket.getOutputStream()
            out.write(packetJsonBytes)
            out.flush()
        }
    }
}`,
  },
  {
    filename: 'ResqSmsReceiver.kt',
    purpose: 'Cellular SMS Emergency Relay & Out-of-App Reporting Receiver',
    code: `package ai.resq.companion.sms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

class ResqSmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        for (sms in messages) {
            val body = sms.messageBody ?: continue
            if (body.startsWith("SOS", ignoreCase = true) || body.startsWith("RESQ", ignoreCase = true)) {
                // Requires active cellular signal (SMS does not operate without cellular towers).
                // Forward parsed payload to local store or RESQ /api/sms/webhook when gateway online.
            }
        }
    }
}`,
  },
  {
    filename: 'AndroidManifest.xml',
    purpose: 'Required Android 14+ Permissions for BLE Mesh, Wi-Fi Direct, Location & SMS',
    code: `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="ai.resq.companion">
    <uses-permission android:name="android.permission.BLUETOOTH_SCAN" />
    <uses-permission android:name="android.permission.BLUETOOTH_ADVERTISE" />
    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />
    <uses-permission android:name="android.permission.NEARBY_WIFI_DEVICES" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.RECEIVE_SMS" />
    <uses-permission android:name="android.permission.SEND_SMS" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
</manifest>`,
  },
];
