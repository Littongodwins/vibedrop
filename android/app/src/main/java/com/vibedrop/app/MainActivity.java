package com.vibedrop.app;
import android.Manifest;
import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.*;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.graphics.Color;
import java.util.ArrayList;

public class MainActivity extends Activity {
    private static final String HOST="littongodwins.github.io", START="https://"+HOST+"/vibedrop/beta/?v=6";
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private PermissionRequest pending;
    private static final int PICK=71, CAPTURE=72;
    private boolean allowed(Uri u){return u!=null&&"https".equals(u.getScheme())&&HOST.equalsIgnoreCase(u.getHost())&&u.getPath()!=null&&u.getPath().startsWith("/vibedrop/");}
    @Override public void onCreate(Bundle saved){super.onCreate(saved);
        web=new WebView(this);web.setBackgroundColor(Color.rgb(16,16,26));
        FrameLayout root=new FrameLayout(this);
        root.addView(web,new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));
        root.setOnApplyWindowInsetsListener((v,i)->{v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;});
        setContentView(root);root.requestApplyInsets();
        WebSettings ws=web.getSettings();ws.setJavaScriptEnabled(true);ws.setDomStorageEnabled(true);ws.setMediaPlaybackRequiresUserGesture(true);ws.setAllowFileAccess(false);ws.setAllowContentAccess(true);ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r){return r.isForMainFrame()&&!allowed(r.getUrl());}
            @Override public boolean shouldOverrideUrlLoading(WebView v,String url){return !allowed(Uri.parse(url));}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){if(!allowed(Uri.parse(v.getUrl())))return false;if(chooser!=null)chooser.onReceiveValue(null);chooser=callback;try{startActivityForResult(params.createIntent(),PICK);return true;}catch(Exception e){chooser.onReceiveValue(null);chooser=null;return false;}}
            @Override public void onPermissionRequest(PermissionRequest r){runOnUiThread(()->{
                if(!allowed(Uri.parse(web.getUrl()))||!"https".equals(r.getOrigin().getScheme())||!HOST.equalsIgnoreCase(r.getOrigin().getHost())){r.deny();return;}
                if(pending!=null){pending.deny();pending=null;}
                ArrayList<String> perms=new ArrayList<>();
                for(String s:r.getResources()){String p=PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(s)?Manifest.permission.CAMERA:PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(s)?Manifest.permission.RECORD_AUDIO:null;if(p==null){r.deny();return;}if(checkSelfPermission(p)!=PackageManager.PERMISSION_GRANTED)perms.add(p);}
                if(perms.isEmpty())r.grant(r.getResources());else{pending=r;requestPermissions(perms.toArray(new String[0]),CAPTURE);}
            });}
            @Override public void onPermissionRequestCanceled(PermissionRequest r){if(pending==r)pending=null;}
        });
        web.loadUrl(START);
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){super.onRequestPermissionsResult(request,permissions,results);if(request==CAPTURE&&pending!=null){boolean ok=results.length>0;for(int x:results)ok&=x==PackageManager.PERMISSION_GRANTED;if(ok&&allowed(Uri.parse(web.getUrl())))pending.grant(pending.getResources());else pending.deny();pending=null;}}
    @Override protected void onActivityResult(int request,int result,Intent data){super.onActivityResult(request,result,data);if(request==PICK&&chooser!=null){chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));chooser=null;}}
    @Override public void onBackPressed(){if(web.canGoBack())web.goBack();else super.onBackPressed();}
    @Override protected void onPause(){super.onPause();web.onPause();}
    @Override protected void onResume(){super.onResume();web.onResume();}
    @Override protected void onDestroy(){if(pending!=null){pending.deny();pending=null;}if(chooser!=null){chooser.onReceiveValue(null);chooser=null;}web.destroy();super.onDestroy();}
}
